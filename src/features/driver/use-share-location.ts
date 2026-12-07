import * as Location from 'expo-location';
import { useEffect, useState } from 'react';

import { supabase } from '@/lib/supabase';

/**
 * While the driver has an active order, send their position every ~10 seconds or 25
 * metres. Foreground only: nothing is tracked when the app is closed or between jobs,
 * and the server ignores updates when the driver has no active order (Q19).
 */
export function useShareLocation(active: boolean) {
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    if (!active) return;
    let subscription: Location.LocationSubscription | undefined;
    let cancelled = false;

    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setDenied(true);
        return;
      }
      setDenied(false);
      subscription = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: 10_000, distanceInterval: 25 },
        ({ coords }) => {
          supabase
            .rpc('update_my_location', { p_lat: coords.latitude, p_lng: coords.longitude })
            .then(({ error }) => {
              if (error) console.warn('location update failed', error.message);
            });
        },
      );
      if (cancelled) subscription.remove();
    })();

    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [active]);

  return { denied };
}
