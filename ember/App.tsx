import { useCallback, useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { TitleScreen } from './src/screens/TitleScreen';
import { PlayScreen } from './src/screens/PlayScreen';
import { ResultScreen } from './src/screens/ResultScreen';
import { formatClock, formatDistance } from './src/game/format';
import type { DeathReason, GameState } from './src/game/types';

type Screen = 'title' | 'play' | 'result';

const BEST_TIME = 'ember.bestTimeMs';
const BEST_DIST = 'ember.bestDistanceM';

export default function App() {
  const [screen, setScreen] = useState<Screen>('title');
  const [seedMode, setSeedMode] = useState(false);
  const [runKey, setRunKey] = useState(0);
  const [result, setResult] = useState<{
    timeMs: number;
    distanceM: number;
    reason: DeathReason | null;
  } | null>(null);
  const [bestTime, setBestTime] = useState<string | null>(null);
  const [bestDistance, setBestDistance] = useState<string | null>(null);

  const loadBest = useCallback(async () => {
    const [t, d] = await Promise.all([
      AsyncStorage.getItem(BEST_TIME),
      AsyncStorage.getItem(BEST_DIST),
    ]);
    if (t) setBestTime(formatClock(Number(t)));
    if (d) setBestDistance(formatDistance(Number(d)));
  }, []);

  useEffect(() => {
    loadBest().catch(() => undefined);
  }, [loadBest]);

  const onEnded = useCallback(
    async (state: GameState) => {
      setResult({
        timeMs: state.elapsedMs,
        distanceM: state.distanceM,
        reason: state.deathReason,
      });
      const [t, d] = await Promise.all([
        AsyncStorage.getItem(BEST_TIME),
        AsyncStorage.getItem(BEST_DIST),
      ]);
      const bestT = t ? Number(t) : 0;
      const bestD = d ? Number(d) : 0;
      if (state.elapsedMs > bestT) {
        await AsyncStorage.setItem(BEST_TIME, String(state.elapsedMs));
      }
      if (state.distanceM > bestD) {
        await AsyncStorage.setItem(BEST_DIST, String(state.distanceM));
      }
      await loadBest();
      setScreen('result');
    },
    [loadBest],
  );

  return (
    <>
      <StatusBar style="light" />
      {screen === 'title' ? (
        <TitleScreen
          seedMode={seedMode}
          onToggleSeed={() => setSeedMode((v) => !v)}
          onStart={() => {
            setRunKey((k) => k + 1);
            setScreen('play');
          }}
          bestTime={bestTime}
          bestDistance={bestDistance}
        />
      ) : null}
      {screen === 'play' ? (
        <PlayScreen key={runKey} seedMode={seedMode} onEnded={onEnded} />
      ) : null}
      {screen === 'result' && result ? (
        <ResultScreen
          timeMs={result.timeMs}
          distanceM={result.distanceM}
          reason={result.reason}
          onAgain={() => {
            setRunKey((k) => k + 1);
            setScreen('play');
          }}
          onTitle={() => setScreen('title')}
        />
      ) : null}
    </>
  );
}