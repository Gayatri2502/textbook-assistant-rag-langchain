import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, type HTMLMotionProps } from 'motion/react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** One spring for the whole app, so every surface moves with the same feel. */
export const spring = { type: 'spring', stiffness: 250, damping: 25 } as const;
export const softSpring = { type: 'spring', stiffness: 200, damping: 26, mass: 0.9 } as const;

/** Fade + slight lift + scale on route change. Reduced motion → opacity only. */
export function PageTransition({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.992 }}
      animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.996 }}
      transition={{ ...softSpring, opacity: { duration: 0.3 } }}
    >
      {children}
    </motion.div>
  );
}

/** Children of a <Stagger> enter one after another. */
export function Stagger({ children, className, gap = 0.05 }: { children: ReactNode; className?: string; gap?: number }) {
  return (
    <motion.div className={className} initial="hidden" animate="show" variants={{ hidden: {}, show: { transition: { staggerChildren: gap } } }}>
      {children}
    </motion.div>
  );
}

export function StaggerItem({ children, className, ...rest }: HTMLMotionProps<'div'>) {
  const reduce = useReducedMotion();
  return (
    <motion.div className={className} transition={spring}
      variants={{ hidden: reduce ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }, show: { opacity: 1, y: 0, scale: 1 } }} {...rest}>
      {children}
    </motion.div>
  );
}

/**
 * Segmented control with a sliding glass thumb (shared layout animation).
 * Works as a tab list when `role="tablist"` is passed.
 */
export function Segmented<T extends string>({ options, value, onChange, label, role = 'group', disabled }: {
  options: { id: NoInfer<T>; label: ReactNode; title?: string }[];
  value: T;
  onChange: (id: NoInfer<T>) => void;
  label?: string;
  role?: 'group' | 'tablist';
  disabled?: (id: NoInfer<T>) => boolean;
}) {
  const id = useId();
  return (
    <div className="seg" role={role} aria-label={label}>
      {options.map(o => (
        <button key={o.id} type="button" title={o.title} disabled={disabled?.(o.id)}
          role={role === 'tablist' ? 'tab' : undefined}
          aria-selected={role === 'tablist' ? value === o.id : undefined}
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}>
          {value === o.id && <motion.span layoutId={`seg-${id}`} className="seg-thumb" transition={spring} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Layered glass modal: blurred backdrop, spring-in panel, Escape and backdrop click close it, focus moves inside. */
export function Modal({ open, onClose, labelledBy, children, width = 'max-w-lg' }: {
  open: boolean; onClose(): void; labelledBy: string; children: ReactNode; width?: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', onKey);
    const t = setTimeout(() => panel.current?.querySelector<HTMLElement>('button, input, select, textarea')?.focus(), 30);
    return () => { window.removeEventListener('keydown', onKey); clearTimeout(t); previous?.focus?.(); };
  }, [open]);
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div key="modal" className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby={labelledBy}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
          <motion.div className="absolute inset-0" style={{ background: 'var(--scrim)', backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)' }} onClick={onClose} aria-hidden />
          <motion.div ref={panel} className={`relative w-full ${width} glass-strong rounded-[22px] p-6`}
            initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 14 }}
            animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 8 }}
            transition={spring}>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** Pulls its child a few pixels toward the pointer. Disabled for reduced motion and touch. */
export function Magnetic({ children, strength = 0.18, className }: { children: ReactNode; strength?: number; className?: string }) {
  const reduce = useReducedMotion();
  const x = useSpring(useMotionValue(0), spring);
  const y = useSpring(useMotionValue(0), spring);
  if (reduce) return <span className={className}>{children}</span>;
  return (
    <motion.span className={`inline-flex ${className ?? ''}`} style={{ x, y }}
      onPointerMove={e => {
        if (e.pointerType !== 'mouse') return;
        const r = e.currentTarget.getBoundingClientRect();
        x.set((e.clientX - r.left - r.width / 2) * strength);
        y.set((e.clientY - r.top - r.height / 2) * strength);
      }}
      onPointerLeave={() => { x.set(0); y.set(0); }}>
      {children}
    </motion.span>
  );
}

/** Ambient background blooms that drift slightly with the cursor (parallax). */
export function Ambient() {
  const reduce = useReducedMotion();
  const x = useSpring(0, { stiffness: 40, damping: 20 });
  const y = useSpring(0, { stiffness: 40, damping: 20 });
  useEffect(() => {
    if (reduce) return;
    const move = (e: PointerEvent) => { x.set((e.clientX / window.innerWidth - 0.5) * -24); y.set((e.clientY / window.innerHeight - 0.5) * -18); };
    window.addEventListener('pointermove', move, { passive: true });
    return () => window.removeEventListener('pointermove', move);
  }, [reduce, x, y]);
  return <motion.div className="ambient" style={{ x, y }} aria-hidden />;
}
