import { useRef } from 'react';
import { motion, useScroll, useTransform } from 'motion/react';
import { REPO, TEAMS } from '../content';
import { Lines } from '../fx';
import { EASE } from '../motion';
import { Button } from '../Section';
import { ThreadDemo } from './ThreadDemo';

const rise = (delay: number) => ({ initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.8, ease: EASE, delay } });

export function Hero() {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] });
  // The demo opens up like a cut to a wider shot while the headline drifts away.
  const frame = useTransform(scrollYProgress, [0, 0.45], [0.9, 1]);
  const drift = useTransform(scrollYProgress, [0, 0.5], [0, -48]);
  return (
    <section ref={ref} id="top" className="overflow-hidden bg-rail pb-16 pt-16 md:pb-[104px] md:pt-[104px]">
      <div className="mx-auto w-full max-w-[1200px] px-4 md:px-6">
        <motion.div style={{ y: drift }}>
          <h1 className="text-[clamp(2.75rem,8.4vw,7rem)] leading-[0.98] tracking-[-0.03em]">
            <Lines lines={['Agents for', 'any kind of work.']} />
          </h1>
          <motion.p {...rise(0.7)} className="mt-6 max-w-[58ch] text-lg leading-7">
            Ark is a desktop app where you create your own agents - a copywriter, a contract reviewer, a bookkeeper, a developer - and put them in a team that plans
            with you and does the work. On your own subscriptions, on your own machine.
          </motion.p>
          <motion.div {...rise(0.85)} className="mt-8 flex flex-wrap items-center gap-3">
            <Button href={REPO}>View on GitHub</Button>
            <Button href="#install" kind="ghost">
              Build from source
            </Button>
          </motion.div>
          <motion.p {...rise(0.95)} className="mt-4 text-sm text-muted">Windows. Open source, MIT license.</motion.p>
          <ul aria-label="Ready teams" className="mt-10 flex max-w-[860px] flex-wrap gap-2">
            {TEAMS.map((t, i) => (
              <motion.li
                key={t.id}
                initial={{ opacity: 0, scale: 0.88 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.5, ease: EASE, delay: 1.1 + i * 0.07 }}
                className="rounded-full bg-raised px-3 py-1 text-sm text-body"
              >
                {t.name}
              </motion.li>
            ))}
          </ul>
        </motion.div>
        <motion.div style={{ scale: frame }} className="origin-top">
          <ThreadDemo />
        </motion.div>
      </div>
    </section>
  );
}
