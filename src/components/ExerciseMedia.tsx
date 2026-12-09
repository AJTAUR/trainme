"use client";

import { useState } from "react";
import type { ExerciseSummary } from "@/lib/exerciseSearch";

type Props = {
  exercise: Pick<ExerciseSummary, "name" | "primaryMuscles" | "imageUrls" | "mediaUrl">;
  className?: string;
  eager?: boolean;
};

const VIDEO_RE = /\.(mp4|webm|mov)(\?.*)?$/i;
const fill = "absolute inset-0 h-full w-full object-cover";

export function ExerciseMedia({ exercise, className = "aspect-[4/3] w-full", eager = false }: Props) {
  const [mediaFailed, setMediaFailed] = useState(false);
  const [imagesFailed, setImagesFailed] = useState(false);
  const loading = eager ? "eager" : "lazy";
  const box = `relative overflow-hidden rounded-md bg-neutral-100 dark:bg-neutral-800 ${className}`;
  const { name, mediaUrl, imageUrls } = exercise;

  if (mediaUrl && !mediaFailed) {
    return (
      <div className={box}>
        {VIDEO_RE.test(mediaUrl) ? (
          <video
            src={mediaUrl}
            autoPlay
            loop
            muted
            playsInline
            aria-label={name}
            onError={() => setMediaFailed(true)}
            className={fill}
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={mediaUrl} alt={name} loading={loading} onError={() => setMediaFailed(true)} className={fill} />
        )}
      </div>
    );
  }

  if (imageUrls.length >= 2 && !imagesFailed) {
    return (
      <div className={box}>
        {imageUrls.slice(0, 2).map((url, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={url + i}
            src={url}
            alt={name}
            loading={loading}
            onError={() => setImagesFailed(true)}
            className={`${fill} exercise-crossfade ${i === 0 ? "opacity-100" : "opacity-0"}`}
          />
        ))}
      </div>
    );
  }

  if (imageUrls.length === 1 && !imagesFailed) {
    return (
      <div className={box}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrls[0]} alt={name} loading={loading} onError={() => setImagesFailed(true)} className={fill} />
      </div>
    );
  }

  return (
    <div className={`${box} flex flex-col items-center justify-center gap-0.5 p-1 text-center`}>
      <span className="line-clamp-2 text-xs font-semibold leading-tight text-neutral-700 dark:text-neutral-200">{name}</span>
      {exercise.primaryMuscles[0] && (
        <span className="text-[10px] leading-tight text-neutral-500">{exercise.primaryMuscles[0]}</span>
      )}
    </div>
  );
}
