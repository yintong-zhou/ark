/** "claude-haiku-5-5" reads "haiku 5.5"; names that do not follow that shape are left as they are. */
export const shortModel = (model: string): string => {
  const m = /^claude-([a-z]+)-(\d+)-(\d+)$/.exec(model);
  return m ? `${m[1]} ${m[2]}.${m[3]}` : model;
};

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 });
/** A token count in three digits: "302K", "1.53M", "228". */
export const tok = (n: number): string => compact.format(n);

/** An agent's name as alias and role: its own fields, else its "<alias> - <role>" name split in two. */
export function nameParts(name: string, agent?: { alias?: string; role?: string }): { alias: string; role?: string } {
  if (agent?.alias) return { alias: agent.alias, ...(agent.role && { role: agent.role }) };
  const at = name.indexOf(' - ');
  return at > 0 ? { alias: name.slice(0, at), role: name.slice(at + 3) } : { alias: name };
}
