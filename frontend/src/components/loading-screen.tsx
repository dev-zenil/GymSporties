"use client";

export function LoadingScreen({
  label = "Loading GymSporties...",
  fullScreen = true,
}: {
  label?: string;
  fullScreen?: boolean;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={
        fullScreen
          ? "fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#000000]/95 backdrop-blur-md px-6"
          : "min-h-[45vh] w-full flex flex-col items-center justify-center py-12 px-6"
      }
    >
      <div className="relative flex items-center justify-center h-20 w-20">
        {/* Outer static track */}
        <span className="absolute inset-0 rounded-full border-2 border-[#313030]" />
        {/* Primary gold spinning arc */}
        <span className="absolute inset-0 rounded-full border-2 border-transparent border-t-[#FFB70F] border-r-[#FFB70F]/60 animate-spin" />
        {/* Inner counter-rotating subtle arc */}
        <span
          className="absolute inset-2.5 rounded-full border border-transparent border-b-[#FFB70F]/70 animate-spin"
          style={{ animationDirection: "reverse", animationDuration: "1.4s" }}
        />
        {/* Center GS monogram */}
        <span className="font-display text-lg font-bold tracking-tight text-white">
          G<span className="text-[#FFB70F]">S</span>
        </span>
      </div>

      <div className="mt-5 flex flex-col items-center gap-1.5 text-center">
        <img
          src="/gs-wordmark.png"
          alt="GymSporties"
          className="h-5 w-auto object-contain opacity-95"
        />
        <p className="font-mono-num text-xs font-medium text-[#ADABAA] tracking-wide">
          {label}
        </p>
      </div>
    </div>
  );
}
