use crate::models::SleepWakeEvent;
use crate::telemetry::TelemetryHub;
use anyhow::{Result, anyhow};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio_util::sync::CancellationToken;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MinecraftHandshake {
    pub protocol_version: i32,
    pub server_address: String,
    pub server_port: u16,
    pub next_state: i32, // 1 = Status, 2 = Login, 3 = Transfer
}

#[derive(Clone)]
pub struct SleepProxyManager {
    active_sleepers: Arc<Mutex<HashMap<String, CancellationToken>>>,
}

impl SleepProxyManager {
    pub fn new() -> Self {
        Self {
            active_sleepers: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn is_sleeping(&self, server_id: &str) -> bool {
        self.active_sleepers.lock().unwrap().contains_key(server_id)
    }

    pub fn count(&self) -> usize {
        self.active_sleepers.lock().unwrap().len()
    }

    pub fn stop_sleeping(&self, server_id: &str) {
        if let Some(token) = self.active_sleepers.lock().unwrap().remove(server_id) {
            token.cancel();
        }
    }

    pub fn stop_all(&self) {
        let mut map = self.active_sleepers.lock().unwrap();
        for (_, token) in map.drain() {
            token.cancel();
        }
    }

    /// Binds a lightweight TCP listener on the Minecraft port while Java is stopped.
    /// Responds to Server List Pings (`next_state == 1`) with custom MOTD JSON, and on
    /// Login (`next_state == 2` | `3`) drops the listener immediately and invokes `on_wake`.
    pub async fn start_sleep_listener<F, Fut>(
        &self,
        server_id: String,
        server_name: String,
        port: u16,
        sleep_motd: String,
        telemetry: TelemetryHub,
        app: Option<AppHandle>,
        on_wake: F,
    ) -> Result<()>
    where
        F: Fn(Option<String>) -> Fut + Send + Sync + 'static,
        Fut: std::future::Future<Output = Result<()>> + Send + 'static,
    {
        self.stop_sleeping(&server_id);

        let listener = TcpListener::bind(("0.0.0.0", port))
            .await
            .map_err(|e| anyhow!("Failed to bind sleep proxy listener on port {}: {}", port, e))?;

        let cancel = CancellationToken::new();
        {
            self.active_sleepers
                .lock()
                .unwrap()
                .insert(server_id.clone(), cancel.clone());
        }

        let sleeping_evt = SleepWakeEvent {
            server_id: server_id.clone(),
            server_name: server_name.clone(),
            event_type: "sleeping".to_string(),
            trigger_player: None,
            port,
            timestamp: chrono::Utc::now().timestamp(),
        };
        if let Some(ref a) = app {
            let _ = a.emit("server-sleep-event", &sleeping_evt);
        }
        if let Ok(v) = serde_json::to_value(&sleeping_evt) {
            telemetry.broadcast("server-sleep-event", v);
        }

        let active_map = self.active_sleepers.clone();
        let wake_cb = Arc::new(on_wake);
        let conn_semaphore = Arc::new(tokio::sync::Semaphore::new(64));
        let (wake_tx, mut wake_rx) = tokio::sync::mpsc::channel::<Option<String>>(1);

        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = cancel.cancelled() => {
                        break;
                    }
                    Some(player_name) = wake_rx.recv() => {
                        log::info!(
                            "[SleepProxy] Wake-on-Join triggered for '{}' (player={:?}) on port {}",
                            server_id,
                            player_name,
                            port
                        );
                        // Immediately drop listener so Java server can bind cleanly without EADDRINUSE
                        cancel.cancel();
                        active_map.lock().unwrap().remove(&server_id);
                        drop(listener);

                        let waking_evt = SleepWakeEvent {
                            server_id: server_id.clone(),
                            server_name: server_name.clone(),
                            event_type: "waking".to_string(),
                            trigger_player: player_name.clone(),
                            port,
                            timestamp: chrono::Utc::now().timestamp(),
                        };
                        if let Some(ref a) = app {
                            let _ = a.emit("server-sleep-event", &waking_evt);
                        }
                        if let Ok(v) = serde_json::to_value(&waking_evt) {
                            telemetry.broadcast("server-sleep-event", v);
                        }

                        if let Err(err) = (wake_cb)(player_name).await {
                            log::error!("[SleepProxy] Failed waking server '{}': {}", server_id, err);
                            let fail_evt = SleepWakeEvent {
                                server_id: server_id.clone(),
                                server_name: server_name.clone(),
                                event_type: "wake_failed".to_string(),
                                trigger_player: None,
                                port,
                                timestamp: chrono::Utc::now().timestamp(),
                            };
                            if let Some(ref a) = app {
                                let _ = a.emit("server-sleep-event", &fail_evt);
                            }
                            if let Ok(v) = serde_json::to_value(&fail_evt) {
                                telemetry.broadcast("server-sleep-event", v);
                            }
                        }
                        break;
                    }
                    accepted = listener.accept() => {
                        let Ok((mut stream, _addr)) = accepted else {
                            break;
                        };
                        let Ok(permit) = conn_semaphore.clone().try_acquire_owned() else {
                            drop(stream);
                            continue;
                        };
                        let motd = sleep_motd.clone();
                        let wake_sender = wake_tx.clone();
                        tokio::spawn(async move {
                            let _permit = permit;
                            if let Ok(ClientAction::WakeRequested(player_name)) =
                                handle_incoming_mc_client(&mut stream, &motd).await
                            {
                                drop(stream);
                                let _ = wake_sender.try_send(player_name);
                            }
                        });
                    }
                }
            }

            active_map.lock().unwrap().remove(&server_id);
        });

        Ok(())
    }
}

#[derive(Debug, PartialEq, Eq)]
enum ClientAction {
    Pinged,
    WakeRequested(Option<String>),
}

async fn handle_incoming_mc_client(stream: &mut TcpStream, sleep_motd: &str) -> Result<ClientAction> {
    let packet = tokio::time::timeout(
        std::time::Duration::from_secs(4),
        read_mc_packet(stream),
    )
    .await
    .map_err(|_| anyhow!("Timed out waiting for Minecraft handshake"))??;

    let handshake = parse_handshake_packet(&packet)?;

    if handshake.next_state == 1 {
        // Server List Ping: read Status Request (0x00)
        if let Ok(Ok(req_pkt)) = tokio::time::timeout(
            std::time::Duration::from_secs(2),
            read_mc_packet(stream),
        )
        .await
        {
            if let Ok((pkt_id, _)) = read_varint_from_slice(&req_pkt) {
                if pkt_id == 0x00 {
                    let resp = build_status_response_packet(handshake.protocol_version, sleep_motd)?;
                    stream.write_all(&resp).await?;
                }
            }
        }

        // Optional Ping (0x01) -> echo Pong payload
        if let Ok(Ok(ping_pkt)) = tokio::time::timeout(
            std::time::Duration::from_secs(2),
            read_mc_packet(stream),
        )
        .await
        {
            if let Ok((pkt_id, offset)) = read_varint_from_slice(&ping_pkt) {
                if pkt_id == 0x01 && ping_pkt.len() >= offset + 8 {
                    let pong = wrap_mc_packet(0x01, &ping_pkt[offset..offset + 8]);
                    let _ = stream.write_all(&pong).await;
                }
            }
        }

        let _ = stream.shutdown().await;
        return Ok(ClientAction::Pinged);
    }

    if handshake.next_state == 2 || handshake.next_state == 3 {
        // Attempt to read Login Start packet (0x00) to capture player username cleanly
        let mut player_name = None;
        if let Ok(Ok(login_pkt)) = tokio::time::timeout(
            std::time::Duration::from_millis(800),
            read_mc_packet(stream),
        )
        .await
        {
            if let Ok((pkt_id, mut offset)) = read_varint_from_slice(&login_pkt) {
                if pkt_id == 0x00 {
                    if let Ok(name) = read_mc_string_from_slice(&login_pkt, &mut offset) {
                        player_name = Some(name);
                    }
                }
            }
        }

        let wake_msg = "§eServer is waking up!\n§7Starting Minecraft server now — please click Reconnect in a few seconds.";
        let disconnect_pkt = build_login_disconnect_packet(wake_msg)?;
        let _ = stream.write_all(&disconnect_pkt).await;
        let _ = stream.flush().await;
        let _ = stream.shutdown().await;
        return Ok(ClientAction::WakeRequested(player_name));
    }

    Err(anyhow!("Unsupported handshake next_state {}", handshake.next_state))
}

pub async fn read_varint_async(stream: &mut TcpStream) -> Result<i32> {
    let mut num_read = 0;
    let mut result: i32 = 0;
    loop {
        let mut buf = [0u8; 1];
        stream.read_exact(&mut buf).await?;
        let byte = buf[0];
        let value = (byte & 0b0111_1111) as i32;
        result |= value << (7 * num_read);
        num_read += 1;
        if num_read > 5 {
            return Err(anyhow!("VarInt too large"));
        }
        if (byte & 0b1000_0000) == 0 {
            break;
        }
    }
    Ok(result)
}

pub fn write_varint(out: &mut Vec<u8>, mut value: i32) {
    let mut uval = value as u32;
    loop {
        let mut temp = (uval & 0b0111_1111) as u8;
        uval >>= 7;
        if uval != 0 {
            temp |= 0b1000_0000;
        }
        out.push(temp);
        if uval == 0 {
            break;
        }
    }
    let _ = &mut value;
}

pub fn read_varint_from_slice(slice: &[u8]) -> Result<(i32, usize)> {
    let mut num_read = 0;
    let mut result: i32 = 0;
    while num_read < slice.len() {
        let byte = slice[num_read];
        let value = (byte & 0b0111_1111) as i32;
        result |= value << (7 * num_read);
        num_read += 1;
        if num_read > 5 {
            return Err(anyhow!("VarInt too large"));
        }
        if (byte & 0b1000_0000) == 0 {
            return Ok((result, num_read));
        }
    }
    Err(anyhow!("Truncated VarInt"))
}

pub fn read_mc_string_from_slice(slice: &[u8], offset: &mut usize) -> Result<String> {
    let (len, consumed) = read_varint_from_slice(&slice[*offset..])?;
    *offset += consumed;
    if len < 0 || *offset + (len as usize) > slice.len() {
        return Err(anyhow!("Invalid MC string length"));
    }
    let end = *offset + (len as usize);
    let s = String::from_utf8(slice[*offset..end].to_vec())?;
    *offset = end;
    Ok(s)
}

pub fn write_mc_string(out: &mut Vec<u8>, text: &str) {
    let bytes = text.as_bytes();
    write_varint(out, bytes.len() as i32);
    out.extend_from_slice(bytes);
}

async fn read_mc_packet(stream: &mut TcpStream) -> Result<Vec<u8>> {
    let len = read_varint_async(stream).await?;
    if len <= 0 || len > 32_768 {
        return Err(anyhow!("Invalid Minecraft packet length: {}", len));
    }
    let mut buf = vec![0u8; len as usize];
    stream.read_exact(&mut buf).await?;
    Ok(buf)
}

pub fn parse_handshake_packet(payload: &[u8]) -> Result<MinecraftHandshake> {
    let (packet_id, mut offset) = read_varint_from_slice(payload)?;
    if packet_id != 0x00 {
        return Err(anyhow!("Expected Handshake packet 0x00, got {}", packet_id));
    }
    let (protocol_version, c1) = read_varint_from_slice(&payload[offset..])?;
    offset += c1;
    let server_address = read_mc_string_from_slice(payload, &mut offset)?;
    if offset + 2 > payload.len() {
        return Err(anyhow!("Truncated handshake port"));
    }
    let server_port = u16::from_be_bytes([payload[offset], payload[offset + 1]]);
    offset += 2;
    let (next_state, _) = read_varint_from_slice(&payload[offset..])?;

    Ok(MinecraftHandshake {
        protocol_version,
        server_address,
        server_port,
        next_state,
    })
}

pub fn wrap_mc_packet(packet_id: i32, body: &[u8]) -> Vec<u8> {
    let mut inner = Vec::with_capacity(body.len() + 5);
    write_varint(&mut inner, packet_id);
    inner.extend_from_slice(body);

    let mut packet = Vec::with_capacity(inner.len() + 5);
    write_varint(&mut packet, inner.len() as i32);
    packet.extend_from_slice(&inner);
    packet
}

pub fn build_status_response_packet(protocol_version: i32, sleep_motd: &str) -> Result<Vec<u8>> {
    let json = serde_json::json!({
        "version": {
            "name": "MCSet Sleep Mode",
            "protocol": protocol_version
        },
        "players": {
            "max": 20,
            "online": 0,
            "sample": []
        },
        "description": {
            "text": sleep_motd
        },
        "enforcesSecureChat": false
    });
    let mut body = Vec::new();
    write_mc_string(&mut body, &json.to_string());
    Ok(wrap_mc_packet(0x00, &body))
}

pub fn build_login_disconnect_packet(reason: &str) -> Result<Vec<u8>> {
    let json = serde_json::json!({ "text": reason });
    let mut body = Vec::new();
    write_mc_string(&mut body, &json.to_string());
    Ok(wrap_mc_packet(0x00, &body))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_client_handshake_bytes(protocol: i32, host: &str, port: u16, next_state: i32) -> Vec<u8> {
        let mut body = Vec::new();
        write_varint(&mut body, protocol);
        write_mc_string(&mut body, host);
        body.extend_from_slice(&port.to_be_bytes());
        write_varint(&mut body, next_state);
        wrap_mc_packet(0x00, &body)
    }

    #[test]
    fn test_varint_and_handshake_codec() {
        let mut encoded = Vec::new();
        write_varint(&mut encoded, 767);
        let (decoded, used) = read_varint_from_slice(&encoded).unwrap();
        assert_eq!(decoded, 767);
        assert_eq!(used, encoded.len());

        let full_pkt = build_client_handshake_bytes(767, "localhost", 25565, 1);
        let (_pkt_len, hdr) = read_varint_from_slice(&full_pkt).unwrap();
        let parsed = parse_handshake_packet(&full_pkt[hdr..]).unwrap();
        assert_eq!(parsed.protocol_version, 767);
        assert_eq!(parsed.server_address, "localhost");
        assert_eq!(parsed.server_port, 25565);
        assert_eq!(parsed.next_state, 1);
    }

    #[tokio::test]
    async fn test_sleep_proxy_ping_and_wake_flow() {
        let probe = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = probe.local_addr().unwrap().port();
        drop(probe);

        let mgr = SleepProxyManager::new();
        let hub = TelemetryHub::new();
        let woke = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let woke_clone = woke.clone();

        mgr.start_sleep_listener(
            "srv-1".to_string(),
            "TestWorld".to_string(),
            port,
            "Server is sleeping — join to wake!".to_string(),
            hub,
            None,
            move |_player| {
                let w = woke_clone.clone();
                async move {
                    w.store(true, std::sync::atomic::Ordering::SeqCst);
                    Ok(())
                }
            },
        )
        .await
        .unwrap();

        // Client 1: Server List Ping (next_state = 1) -> stays sleeping & receives custom MOTD
        {
            let mut client = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
            client
                .write_all(&build_client_handshake_bytes(767, "127.0.0.1", port, 1))
                .await
                .unwrap();
            client.write_all(&wrap_mc_packet(0x00, &[])).await.unwrap();

            let resp_pkt = read_mc_packet(&mut client).await.unwrap();
            let (id, mut off) = read_varint_from_slice(&resp_pkt).unwrap();
            assert_eq!(id, 0x00);
            let json_str = read_mc_string_from_slice(&resp_pkt, &mut off).unwrap();
            assert!(json_str.contains("Server is sleeping"));
            assert!(!woke.load(std::sync::atomic::Ordering::SeqCst));
        }

        // Client 2: Login (next_state = 2) -> drops listener and wakes Java server
        {
            let mut client = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
            client
                .write_all(&build_client_handshake_bytes(767, "127.0.0.1", port, 2))
                .await
                .unwrap();
            let mut login_body = Vec::new();
            write_mc_string(&mut login_body, "Alex");
            login_body.extend_from_slice(&[0u8; 16]);
            client
                .write_all(&wrap_mc_packet(0x00, &login_body))
                .await
                .unwrap();

            let disc_pkt = read_mc_packet(&mut client).await.unwrap();
            let (id, mut off) = read_varint_from_slice(&disc_pkt).unwrap();
            assert_eq!(id, 0x00);
            let reason = read_mc_string_from_slice(&disc_pkt, &mut off).unwrap();
            assert!(reason.contains("waking up"));
        }

        tokio::time::sleep(std::time::Duration::from_millis(80)).await;
        assert!(woke.load(std::sync::atomic::Ordering::SeqCst));
        assert!(!mgr.is_sleeping("srv-1"));
    }
}
