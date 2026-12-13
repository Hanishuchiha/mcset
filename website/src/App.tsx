import { useEffect, useState } from 'react';
import { AllPlatformsModal } from './components/AllPlatformsModal';
import { DifferentiatorsSection } from './components/DifferentiatorsSection';
import { Footer } from './components/Footer';
import { Hero } from './components/Hero';
import { InteractiveShowcase } from './components/InteractiveShowcase';
import { Navbar } from './components/Navbar';
import { LiveRepoStats, detectVisitorEnvironment, fetchLiveRepoStats } from './config/releases';

export function App() {
  const [env] = useState(() => detectVisitorEnvironment());
  const [stats, setStats] = useState<LiveRepoStats>({
    totalDownloads: null,
    stars: null,
    loaded: false,
    latestVersion: null,
    releaseUrl: null,
    assets: null,
  });
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchLiveRepoStats(controller.signal).then((result) => {
      if (!controller.signal.aborted) {
        setStats(result);
      }
    });
    return () => controller.abort();
  }, []);

  return (
    <div className="min-h-screen bg-[#030712] bg-tech-grid text-slate-100">
      <Navbar stats={stats} onOpenAllPlatforms={() => setModalOpen(true)} />
      <main>
        <Hero env={env} stats={stats} onOpenAllPlatforms={() => setModalOpen(true)} />
        <DifferentiatorsSection />
        <InteractiveShowcase />
      </main>
      <Footer stats={stats} onOpenAllPlatforms={() => setModalOpen(true)} />
      <AllPlatformsModal open={modalOpen} stats={stats} onClose={() => setModalOpen(false)} />
    </div>
  );
}

export default App;
