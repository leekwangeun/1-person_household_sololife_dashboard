import { useCallback, useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { SEOUL_CITY_HALL, SEED_RUN_MPS, SPEED_CAP_MPS, TICK_MS } from '../game/config';
import {
  createGame,
  igniteBlaze,
  nearestShadeMeters,
  throwFlare,
  tick,
} from '../game/engine';
import { bearingDeg, haversineMeters, moveTowards } from '../game/geo';
import type { GameState, LatLng } from '../game/types';

type LocSample = {
  pos: LatLng;
  heading: number;
  speedMps: number;
  atMs: number;
};

export function useGameEngine(seedMode: boolean) {
  const [state, setState] = useState<GameState | null>(null);
  const [denied, setDenied] = useState(false);
  const [follow, setFollow] = useState(true);
  const stateRef = useRef<GameState | null>(null);
  const locRef = useRef<LocSample | null>(null);
  const targetRef = useRef<LatLng | null>(null);
  const lastTickRef = useRef<number>(0);
  const watchRef = useRef<Location.LocationSubscription | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopLoop = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    watchRef.current?.remove();
    watchRef.current = null;
    deactivateKeepAwake('ember-run');
  }, []);

  const start = useCallback(async () => {
    stopLoop();
    let origin = SEOUL_CITY_HALL;
    let useSeed = seedMode;
    locRef.current = null;

    if (!seedMode) {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setDenied(true);
        useSeed = true;
      } else {
        setDenied(false);
        const current = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.BestForNavigation,
        });
        origin = {
          lat: current.coords.latitude,
          lng: current.coords.longitude,
        };
        locRef.current = {
          pos: origin,
          heading: current.coords.heading ?? 0,
          speedMps: Math.max(0, current.coords.speed ?? 0),
          atMs: Date.now(),
        };
        watchRef.current = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.BestForNavigation,
            timeInterval: 400,
            distanceInterval: 1,
          },
          (loc) => {
            const pos = {
              lat: loc.coords.latitude,
              lng: loc.coords.longitude,
            };
            const prev = locRef.current;
            let speed = loc.coords.speed ?? -1;
            if (speed < 0 && prev) {
              const dt = Math.max(0.2, (Date.now() - prev.atMs) / 1000);
              speed = haversineMeters(prev.pos, pos) / dt;
            }
            locRef.current = {
              pos,
              heading: loc.coords.heading ?? prev?.heading ?? 0,
              speedMps: Math.min(SPEED_CAP_MPS, Math.max(0, speed)),
              atMs: Date.now(),
            };
          },
        );
      }
    } else {
      setDenied(false);
    }

    const nowMs = Date.now();
    const game = createGame({ origin, nowMs, seedMode: useSeed });
    stateRef.current = game;
    lastTickRef.current = nowMs;
    locRef.current = locRef.current ?? {
      pos: origin,
      heading: 0,
      speedMps: 0,
      atMs: nowMs,
    };
    targetRef.current = null;
    setState(game);
    setFollow(true);
    await activateKeepAwakeAsync('ember-run');

    intervalRef.current = setInterval(() => {
      const current = stateRef.current;
      if (!current || current.status === 'dead') return;
      const tickNow = Date.now();
      const dt = Math.min(0.22, (tickNow - lastTickRef.current) / 1000);
      lastTickRef.current = tickNow;

      let pos = current.player.pos;
      let heading = current.player.heading;
      let speedMps = 0;

      if (current.seedMode) {
        const target = targetRef.current;
        if (target) {
          const next = moveTowards(pos, target, SEED_RUN_MPS * dt);
          heading = bearingDeg(pos, target);
          speedMps = haversineMeters(pos, next) < 0.2 ? 0 : SEED_RUN_MPS;
          pos = next;
          if (haversineMeters(pos, target) < 2) {
            targetRef.current = null;
            speedMps = 0;
          }
        }
      } else if (locRef.current) {
        pos = locRef.current.pos;
        heading = locRef.current.heading;
        speedMps = locRef.current.speedMps;
      }

      const next = tick(current, {
        nowMs: tickNow,
        dt,
        player: { pos, heading, speedMps },
      });
      stateRef.current = next;
      setState(next);
    }, TICK_MS);
  }, [seedMode, stopLoop]);

  useEffect(() => stopLoop, [stopLoop]);

  const setSeedTarget = useCallback((pos: LatLng) => {
    if (!stateRef.current?.seedMode) return;
    targetRef.current = pos;
    setFollow(true);
  }, []);

  const flare = useCallback((shadeId: number) => {
    const current = stateRef.current;
    if (!current) return false;
    const next = throwFlare(current, shadeId);
    if (next === current) return false;
    stateRef.current = next;
    setState(next);
    return true;
  }, []);

  const blaze = useCallback(() => {
    const current = stateRef.current;
    if (!current) return false;
    const next = igniteBlaze(current);
    if (next === current) return false;
    stateRef.current = next;
    setState(next);
    return true;
  }, []);

  return {
    state,
    denied,
    follow,
    setFollow,
    nearestM: state ? nearestShadeMeters(state) : null,
    start,
    setSeedTarget,
    flare,
    blaze,
  };
}