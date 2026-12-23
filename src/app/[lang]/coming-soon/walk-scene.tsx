"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// The photo is two pictures, one behind the headline and one in front of it.
// Neither shows until both have arrived: on a slow connection the headline
// waits alone in the dark, never next to half a picture.
export function WalkScene({ children }: { children: ReactNode }) {
  const scene = useRef<HTMLElement>(null);
  const [arrived, setArrived] = useState(false);

  useEffect(() => {
    let mounted = true;
    const photos = [...(scene.current?.querySelectorAll("img") ?? [])];
    // A photo that fails to load must not hold back the other one.
    void Promise.allSettled(photos.map((photo) => photo.decode())).then(() => {
      if (mounted) setArrived(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <main ref={scene} data-photo={arrived ? "shown" : "waiting"}>
      {children}
    </main>
  );
}
