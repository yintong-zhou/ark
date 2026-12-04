import { useRef, type ReactNode } from 'react';
import { motion, useInView, useReducedMotion, useScroll, useSpring, useTransform, type MotionValue } from 'motion/react';
import { EASE } from './motion';

/**
 * Headline lines that rise out of a mask, one after another. `view` plays them when they scroll into
 * view instead of on load.
 */
export function Lines({ lines, className = '', delay = 0, view = false }: { lines: string[]; className?: string; delay?: number; view?: boolean }) {
  // The wrapper is observed, not the moving line: a line hidden below its mask would never count as visible.
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.6 });
  const play = !view || seen;
  return (
    <span ref={ref} className={className}>
      {lines.map((line, i) => (
        <span key={line} className="block overflow-hidden pb-[0.1em]">
          <motion.span className="block" initial={{ y: '108%' }} animate={{ y: play ? 0 : '108%' }} transition={{ duration: 1, ease: EASE, delay: delay + i * 0.14 }}>
            {line}
          </motion.span>
        </span>
      ))}
    </span>
  );
}

function Word({ word, progress, range }: { word: string; progress: MotionValue<number>; range: [number, number] }) {
  const opacity = useTransform(progress, range, [0.16, 1]);
  return (
    <motion.span style={{ opacity }} className="mr-[0.26em] inline-block">
      {word}
    </motion.span>
  );
}

/** A statement whose words light up one by one as the reader scrolls through it. */
export function ScrollWords({ text, className = '' }: { text: string; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 0.8', 'end 0.45'] });
  const words = text.split(' ');
  if (reduced) return <p className={className}>{text}</p>;
  return (
    <p ref={ref} className={className} aria-label={text}>
      {words.map((w, i) => (
        <span key={i} aria-hidden>
          <Word word={w} progress={scrollYProgress} range={[i / words.length, (i + 1) / words.length]} />
        </span>
      ))}
    </p>
  );
}

/** A thin line at the top of the page that fills as the page is read. */
export function ReadProgress() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 140, damping: 30, mass: 0.4 });
  return <motion.div aria-hidden style={{ scaleX }} className="fixed inset-x-0 top-0 z-30 h-0.5 origin-left bg-ink/70" />;
}

/** A band that wipes open (clip-path) when it scrolls into view: the page's cut between scenes. */
export function Wipe({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ clipPath: 'inset(8% 4% 0% 4% round 14px)', opacity: 0.4 }}
      whileInView={{ clipPath: 'inset(0% 0% 0% 0% round 0px)', opacity: 1 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 1.1, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}
