import { useEffect, useState } from 'react';
import type { PowerProfile } from '../types/chess';

interface BatteryManagerLike {
  level: number;
  charging: boolean;
  addEventListener: (event: string, cb: () => void) => void;
  removeEventListener: (event: string, cb: () => void) => void;
}

interface NavigatorWithBattery {
  getBattery?: () => Promise<BatteryManagerLike>;
}

export interface PowerConfig {
  profile: PowerProfile;
  analysisIntervalMs: number;
  videoWidth: number;
  videoHeight: number;
  targetFps: number;
  label: string;
  description: string;
}

export const POWER_PROFILES: Record<PowerProfile, PowerConfig> = {
  eco: {
    profile: 'eco',
    analysisIntervalMs: 650,
    videoWidth: 480,
    videoHeight: 360,
    targetFps: 10,
    label: 'Эко (1.5 Гц)',
    description: 'Минимальный расход батареи для длинных классических партий',
  },
  balanced: {
    profile: 'balanced',
    analysisIntervalMs: 350,
    videoWidth: 640,
    videoHeight: 480,
    targetFps: 15,
    label: 'Баланс (3 Гц)',
    description: 'Оптимальное соотношение скорости распознавания и заряда',
  },
  precision: {
    profile: 'precision',
    analysisIntervalMs: 180,
    videoWidth: 720,
    videoHeight: 540,
    targetFps: 24,
    label: 'Точный (6 Гц)',
    description: 'Высокая частота анализа кадров для быстрых партий и блица',
  },
};

export function useBatterySaver(initialProfile: PowerProfile = 'eco') {
  const [profile, setProfile] = useState<PowerProfile>(initialProfile);
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
  const [isCharging, setIsCharging] = useState<boolean | null>(null);
  const [isPageHidden, setIsPageHidden] = useState<boolean>(
    typeof document !== 'undefined' ? document.hidden : false
  );

  useEffect(() => {
    const onVisibility = () => setIsPageHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    const nav = navigator as unknown as NavigatorWithBattery;
    if (typeof nav.getBattery !== 'function') return;

    let batteryRef: BatteryManagerLike | null = null;
    let mounted = true;

    const sync = () => {
      if (!batteryRef || !mounted) return;
      setBatteryLevel(Math.round(batteryRef.level * 100));
      setIsCharging(batteryRef.charging);
      // Automatically drop to Eco if battery falls below 20% while unplugged
      if (!batteryRef.charging && batteryRef.level <= 0.2) {
        setProfile('eco');
      }
    };

    nav.getBattery().then((bat) => {
      if (!mounted) return;
      batteryRef = bat;
      sync();
      bat.addEventListener('levelchange', sync);
      bat.addEventListener('chargingchange', sync);
    }).catch(() => {});

    return () => {
      mounted = false;
      if (batteryRef) {
        batteryRef.removeEventListener('levelchange', sync);
        batteryRef.removeEventListener('chargingchange', sync);
      }
    };
  }, []);

  return {
    profile,
    setProfile,
    config: POWER_PROFILES[profile],
    batteryLevel,
    isCharging,
    isPageHidden,
  };
}
