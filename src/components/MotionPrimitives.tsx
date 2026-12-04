import React from 'react';
import { motion, type Transition } from 'motion/react';

export const ARANYA_EASE = [0.16, 1, 0.3, 1] as const;

export const ARANYA_SPRING: Transition = {
  type: 'spring',
  stiffness: 380,
  damping: 32,
  mass: 0.85,
};

export const ARANYA_CANOPY_SPRING: Transition = {
  type: 'spring',
  stiffness: 105,
  damping: 22,
  mass: 1.08,
};

export const ARANYA_FLIP_SPRING: Transition = {
  type: 'spring',
  stiffness: 300,
  damping: 28,
  bounce: 0,
};

export const ARANYA_GENTLE_SPRING: Transition = {
  type: 'spring',
  stiffness: 240,
  damping: 28,
  bounce: 0,
};

export const TACTILE_TAP = { scale: 0.96 } as const;

export function PageTransition({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.22, ease: ARANYA_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function AnimatedModal({
  children,
  onClose,
  ariaLabel,
  maxWidthClass = 'max-w-xl',
}: {
  children: React.ReactNode;
  onClose: () => void;
  ariaLabel: string;
  maxWidthClass?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-[#1E221F]/40 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={ARANYA_SPRING}
        className={`w-full ${maxWidthClass} bg-[#FFFDF9] border border-[#E2DBD0] rounded-2xl shadow-xl`}
      >
        {children}
      </motion.div>
    </motion.div>
  );
}

export function StaggerList({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: 0.035,
          },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 6 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.24, ease: ARANYA_EASE },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
