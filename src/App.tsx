import { useEffect, useState } from 'react';
import type { TrainDef } from './types/railway';
import { getTrain, TRAINS } from './data/trains';
import { WelcomeView } from './components/WelcomeView';
import { TrackerView } from './components/TrackerView';

type ViewState =
  | { page: 'welcome' }
  | { page: 'tracker'; train: TrainDef; mode: '3d' | 'map' };

export function App() {
  const [view, setView] = useState<ViewState>(() => {
    const params = new URLSearchParams(window.location.search);
    const trainNo = params.get('train');
    const mode = params.get('mode') === 'map' ? 'map' : '3d';
    if (trainNo) {
      const found = getTrain(trainNo);
      if (found) return { page: 'tracker', train: found, mode };
    }
    return { page: 'welcome' };
  });

  // Sync URL query params for shareable links
  useEffect(() => {
    const url = new URL(window.location.href);
    if (view.page === 'tracker') {
      url.searchParams.set('train', view.train.number);
      url.searchParams.set('mode', view.mode);
    } else {
      url.searchParams.delete('train');
      url.searchParams.delete('mode');
    }
    window.history.replaceState({}, '', url.toString());
  }, [view]);

  if (view.page === 'tracker') {
    return (
      <TrackerView
        train={view.train}
        initialMode={view.mode}
        onSelectTrain={(train) => setView({ page: 'tracker', train, mode: view.mode })}
        onBackHome={() => setView({ page: 'welcome' })}
      />
    );
  }

  return (
    <WelcomeView
      onTrackTrain={(train, mode = '3d') => setView({ page: 'tracker', train, mode })}
      onOpenRadar={() =>
        setView({
          page: 'tracker',
          train: getTrain('11265') ?? TRAINS[0],
          mode: 'map',
        })
      }
    />
  );
}

export default App;
