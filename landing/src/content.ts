// Links and facts used in more than one place. Everything on the page claims only what the README says.
export const REPO = 'https://github.com/yintong-zhou/ark';
// No release is published yet, so the page points to the repository and to building from source.
export const BUILD_STEPS = ['git clone https://github.com/yintong-zhou/ark.git', 'cd ark', 'npm install', 'npm run dist'];

export type Member = { name: string; role: string };
export type Team = { id: string; name: string; text: string; faceBase: number; members: Member[]; more?: number; caution?: string };

/** The ready teams of Agents > Ready teams, from src/main/services/team-templates.ts and it-services.ts. */
export const TEAMS: Team[] = [
  {
    id: 'it', name: 'IT Services', faceBase: 3, more: 10,
    text: 'Product, development, QA and DevOps. Developers build, the tech lead reviews code and a security agent reviews security.',
    members: [
      { name: 'Nova', role: 'Product manager' }, { name: 'Jarvis', role: 'Development lead' },
      { name: 'Killua', role: 'QA lead' }, { name: 'Atlas', role: 'DevOps lead' },
    ],
  },
  {
    id: 'marketing', name: 'Marketing', faceBase: 14,
    text: 'Strategy, content, SEO, social and campaign analysis.',
    members: [
      { name: 'Maya', role: 'Marketing lead' }, { name: 'Iris', role: 'Brand strategist' }, { name: 'Quill', role: 'Content strategist' },
      { name: 'Wren', role: 'Copywriter' }, { name: 'Radar', role: 'SEO specialist' }, { name: 'Pulse', role: 'Social media manager' },
      { name: 'Vega', role: 'Marketing analyst' }, { name: 'Aegis', role: 'Marketing compliance' },
    ],
  },
  {
    id: 'business', name: 'Business & Strategy', faceBase: 22,
    text: 'Market research, competitors, business models and plans.',
    members: [
      { name: 'Kai', role: 'Strategy lead' }, { name: 'Mira', role: 'Market researcher' }, { name: 'Dex', role: 'Competitive analyst' },
      { name: 'Lena', role: 'Business model analyst' }, { name: 'Sol', role: 'Business writer' }, { name: 'Rook', role: 'Strategy reviewer' },
      { name: 'Bastion', role: 'Risk analyst' },
    ],
  },
  {
    id: 'sales', name: 'Sales & Customers', faceBase: 5,
    text: 'Prospecting, proposals, customer success and support.',
    members: [
      { name: 'Ryder', role: 'Sales lead' }, { name: 'Tracer', role: 'Account researcher' }, { name: 'Bard', role: 'Outbound copywriter' },
      { name: 'Scribe', role: 'Proposal writer' }, { name: 'Haven', role: 'Customer success manager' }, { name: 'Ally', role: 'Support specialist' },
      { name: 'Ledger', role: 'Deal desk reviewer' },
    ],
  },
  {
    id: 'operations', name: 'Operations & Management', faceBase: 12,
    text: 'Project plans, processes, reporting and day-to-day management.',
    members: [
      { name: 'Quinn', role: 'Operations lead' }, { name: 'Mason', role: 'Project manager' }, { name: 'Flow', role: 'Process analyst' },
      { name: 'Ember', role: 'Chief of staff' }, { name: 'Gauge', role: 'Reporting analyst' }, { name: 'Plumb', role: 'Operations reviewer' },
      { name: 'Shield', role: 'Risk and continuity analyst' },
    ],
  },
  {
    id: 'finance', name: 'Finance & Admin', faceBase: 19,
    text: 'Budgets, forecasts, bookkeeping drafts and reporting.',
    caution: 'Prepares work for you and for qualified professionals. It does not give licensed advice.',
    members: [
      { name: 'Cleo', role: 'Finance lead' }, { name: 'Tally', role: 'FP&A analyst' }, { name: 'Penny', role: 'Bookkeeping and invoicing' },
      { name: 'Sum', role: 'Management reporting analyst' }, { name: 'Audit', role: 'Finance reviewer' }, { name: 'Vault', role: 'Controls and compliance analyst' },
    ],
  },
  {
    id: 'people', name: 'People & Hiring', faceBase: 1,
    text: 'Recruiting, job posts, interviews and onboarding.',
    caution: 'Prepares work for you and for qualified professionals. It does not give licensed advice.',
    members: [
      { name: 'Harper', role: 'People lead' }, { name: 'Hunter', role: 'Recruiter' }, { name: 'Ink', role: 'Job post writer' },
      { name: 'Probe', role: 'Interview designer' }, { name: 'Dawn', role: 'Onboarding specialist' }, { name: 'Equity', role: 'Fairness reviewer' },
      { name: 'Statute', role: 'HR policy and compliance analyst' },
    ],
  },
  {
    id: 'editorial', name: 'Editorial & Content', faceBase: 8,
    text: 'Writing, editing, translation and fact-checking.',
    members: [
      { name: 'Marlow', role: 'Editor in chief' }, { name: 'Prose', role: 'Writer' }, { name: 'Frame', role: 'Developmental editor' },
      { name: 'Polish', role: 'Copy editor' }, { name: 'Babel', role: 'Translator and localizer' }, { name: 'Sieve', role: 'Proofreader' },
      { name: 'Verity', role: 'Fact-checker' },
    ],
  },
  {
    id: 'legal', name: 'Legal & Compliance', faceBase: 15,
    text: 'Contract review, policies, privacy and rights, prepared for qualified counsel.',
    caution: 'Prepares work for you and for qualified professionals. It does not give licensed advice.',
    members: [
      { name: 'Justus', role: 'Legal operations lead' }, { name: 'Clause', role: 'Contract analyst' }, { name: 'Charter', role: 'Policy writer' },
      { name: 'Shade', role: 'Privacy and data protection analyst' }, { name: 'Mark', role: 'IP and brand rights analyst' },
      { name: 'Gavel', role: 'Legal quality reviewer' }, { name: 'Sentinel', role: 'Risk and escalation reviewer' },
    ],
  },
];

/** A face id the avatar component knows (face-01 to face-24), spread over the gallery. */
export const faceOf = (base: number, i: number) => `face-${String(((base + i - 1) % 24) + 1).padStart(2, '0')}`;
