import { useCallback, useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { TitleScreen } from './src/screens/TitleScreen';
import { PlayScreen } from './src/screens/PlayScreen';
import { ResultScreen } from './src/screens/ResultScreen';
import { formatClock, formatKills } from './src/game/format';
import type { GameState } from './src/game/types';

type Screen = 'title' | 'play' | 'result';

const BEST_KILLS = 'pulse.bestKills';
const BEST_TIME = 'pulse.bestTimeMs';

export default function App() {
  const [screen, setScreen] = useState<Screen>('title');
  const [seedMode, setSeedMode] = useState(false);
  const [runKey, setRunKey] = useState(0);
  const [result, setResult] = useState<GameState | null>(null);
  const [bestKills, setBestKills] = useState<string | null>(null);
  const [bestTime, setBestTime] = useState<string | null>(null);

  const loadBest = useCallback(async () => {
    const [k, t] = await Promise.all([
      AsyncStorage.getItem(BEST_KILLS),
      AsyncStorage.getItem(BEST_TIME),
    ]);
    if (k) setBestKills(formatKills(Number(k)));
    if (t) setBestTime(formatClock(Number(t)));
  }, []);

  useEffect(() => {
    loadBest().catch(() => undefined);
  }, [loadBest]);

  const onEnded = useCallback(
    async (state: GameState) => {
      setResult(state);
      const [k, t] = await Promise.all([
        AsyncStorage.getItem(BEST_KILLS),
        AsyncStorage.getItem(BEST_TIME),
      ]);
      if (state.kills > Number(k ?? 0)) {
        await AsyncStorage.setItem(BEST_KILLS, String(state.kills));
      }
      if (state.elapsedMs > Number(t ?? 0)) {
        await AsyncStorage.setItem(BEST_TIME, String(state.elapsedMs));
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
            setRunKey((n) => n + 1);
            setScreen('play');
          }}
          bestKills={bestKills}
          bestTime={bestTime}
        />
      ) : null}
      {screen === 'play' ? (
        <PlayScreen key={runKey} seedMode={seedMode} onEnded={onEnded} />
      ) : null}
      {screen === 'result' && result ? (
        <ResultScreen
          won={result.status === 'won'}
          timeMs={result.elapsedMs}
          distanceM={result.distanceM}
          kills={result.kills}
          level={result.level}
          bestCombo={result.bestCombo}
          onAgain={() => {
            setRunKey((n) => n + 1);
            setScreen('play');
          }}
          onTitle={() => setScreen('title')}
        />
      ) : null}
    </>
  );
}