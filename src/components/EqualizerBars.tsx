import React from 'react';

interface EqualizerBarsProps {
  className?: string;
  barClassName?: string;
}

export const EqualizerBars: React.FC<EqualizerBarsProps> = ({
  className = 'h-3.5',
  barClassName = 'bg-[#48D990]',
}) => (
  <span
    aria-hidden="true"
    className={`inline-flex items-end gap-[2px] ${className}`}
  >
    <span className={`w-[2.5px] h-full rounded-full animate-eq-1 ${barClassName}`} />
    <span className={`w-[2.5px] h-full rounded-full animate-eq-2 ${barClassName}`} />
    <span className={`w-[2.5px] h-full rounded-full animate-eq-3 ${barClassName}`} />
  </span>
);
