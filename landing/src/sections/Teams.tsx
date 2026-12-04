import { useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { Avatar } from '../Avatar';
import { cn } from '../cn';
import { TEAMS, faceOf } from '../content';
import { Intro, Section } from '../Section';
import { EASE, SLIDE } from '../motion';

export function Teams() {
  const [id, setId] = useState(TEAMS[1].id);
  const team = TEAMS.find((t) => t.id === id)!;
  return (
    <Section id="teams">
      <Intro title="Teams ready for every kind of work.">
        Nine ready teams, each with a lead who plans, builders who write the deliverables and reviewers who check quality and risk. Add one to your catalog
        with a click, or take a single agent and make it yours. Nothing is saved until you press Save.
      </Intro>
      <div className="mt-12 grid grid-cols-1 gap-8 lg:grid-cols-[320px_1fr] lg:gap-12">
        <LayoutGroup id="teams">
          <div role="tablist" aria-label="Ready teams" className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
            {TEAMS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={t.id === id}
                onClick={() => setId(t.id)}
                className={cn('relative flex h-11 shrink-0 cursor-pointer items-center gap-3 rounded-control px-3 text-[15px] whitespace-nowrap transition-colors', t.id === id ? 'text-ink' : 'text-body hover:text-ink')}
              >
                {t.id === id && <motion.span aria-hidden layoutId="team-hl" transition={SLIDE} className="absolute inset-0 rounded-control bg-raised" />}
                <span className="relative"><Avatar face={faceOf(t.faceBase, 0)} size={24} /></span>
                <span className="relative">{t.name}</span>
              </button>
            ))}
          </div>
        </LayoutGroup>
        <div className="min-w-0 rounded-frame bg-content p-4 md:p-6">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={team.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }} className="min-h-[420px]">
              <h3 className="text-2xl">{team.name}</h3>
              <p className="mt-2 max-w-[56ch] text-[15px] leading-6">{team.text}</p>
              <ul className="mt-6 grid gap-2 sm:grid-cols-2">
                {team.members.map((m, i) => (
                  <motion.li
                    key={m.name}
                    initial={{ opacity: 0, y: 14, scale: 0.94 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.5, ease: EASE, delay: 0.12 + i * 0.05 }}
                    className="flex items-center gap-3 rounded-card bg-raised p-3"
                  >
                    <Avatar face={faceOf(team.faceBase, i)} size={36} />
                    <div className="min-w-0">
                      <p className="text-[15px] text-ink">{m.name}</p>
                      <p className="truncate text-xs text-muted">{m.role}</p>
                    </div>
                  </motion.li>
                ))}
                {team.more && (
                  <li className="flex items-center rounded-card border border-dashed border-body/25 p-3 text-sm text-muted">and {team.more} more specialists</li>
                )}
              </ul>
              {team.caution && <p className="mt-6 max-w-[56ch] text-sm leading-5 text-muted">{team.caution}</p>}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </Section>
  );
}
