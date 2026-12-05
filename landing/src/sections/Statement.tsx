import { ScrollWords } from '../fx';

/** One sentence, lit word by word as it is read: the page says plainly what Ark is before it shows anything else. */
export function Statement() {
  return (
    <section className="border-t border-line bg-content py-24 md:py-[160px]">
      <div className="mx-auto w-full max-w-[1200px] px-4 md:px-6">
        <ScrollWords
          className="max-w-[22em] font-heading text-[clamp(1.9rem,5.2vw,4.25rem)] font-semibold leading-[1.1] tracking-[-0.02em] text-ink"
          text="Ark is not a coding agent. It is a system of agents for any kind of work. You create each agent, give it a role and a task, and put them in a team."
        />
      </div>
    </section>
  );
}
