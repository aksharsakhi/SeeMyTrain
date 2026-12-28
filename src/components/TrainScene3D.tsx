import { useEffect, useRef } from 'react';
import type { AtmosphereMode, CameraMode, LiveTrainSnapshot, TrainDef } from '../types/railway';
import { TrainWorld3D } from '../engine/world3d';

interface TrainScene3DProps {
  train: TrainDef;
  snapshot?: LiveTrainSnapshot | null;
  cameraMode: CameraMode;
  atmosphere: AtmosphereMode;
  showRadarOverlay?: boolean;
  isHero?: boolean;
  className?: string;
}

export function TrainScene3D({
  train,
  snapshot,
  cameraMode,
  atmosphere,
  showRadarOverlay = true,
  isHero = false,
  className = '',
}: TrainScene3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<TrainWorld3D | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const engine = new TrainWorld3D({
      container: el,
      train,
      isHero,
      cameraMode,
      atmosphere,
      showRadarOverlay,
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // Only mount once per lifecycle; updates flow via dedicated effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHero]);

  useEffect(() => {
    engineRef.current?.setTrain(train);
  }, [train]);

  useEffect(() => {
    if (snapshot) {
      engineRef.current?.updateSnapshot(snapshot);
    }
  }, [snapshot]);

  useEffect(() => {
    engineRef.current?.setCameraMode(cameraMode);
  }, [cameraMode]);

  useEffect(() => {
    engineRef.current?.setAtmosphere(atmosphere);
  }, [atmosphere]);

  useEffect(() => {
    engineRef.current?.setRadarOverlay(showRadarOverlay);
  }, [showRadarOverlay]);

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full select-none overflow-hidden cursor-grab active:cursor-grabbing ${className}`}
    />
  );
}
