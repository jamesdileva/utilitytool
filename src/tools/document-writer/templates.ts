export interface DocTemplate {
  id: string;
  name: string;
  description: string;
  title: string;
  content: string;
}

const LETTER = `# [Your Name]

[Your Street Address] · [City, Postcode]
[you@example.com] · [Phone]

[Date]

[Recipient Name]
[Recipient Address]

Dear [Recipient Name],

Write your opening paragraph here — the first sentence should say why you are writing. Keep the letter to one page if you can; short and specific beats long and vague.

Second paragraph: the details. Mention the key facts, dates, or reference numbers the other person needs.

- Main point one
- Main point two (lists are fine in letters too)

Please let me know [what you need from them] by [date]. I can be reached at [phone/email] if anything is unclear.

Yours sincerely,

[Your Name]
`;

const RESUME = `# [Your Full Name]

[City] · [email] · [phone] · [linkedin/url]

## Summary

One or two sentences: who you are, what you do best, and the kind of role you want next.

## Experience

### Role Title — Organisation

*Start month Year – Present*

- Achievement with a number in it (%, time saved, people led)
- What you built, fixed, or improved, and how
- Tools or methods you used

### Previous Role — Organisation

*Start – End*

- Another achievement

## Skills

- Skill cluster one
- Skill cluster two

## Education

**Qualification** — Institution, Year
`;

const MEETING = `# Meeting Notes — [Topic]

**Date:** [YYYY-MM-DD] · **Attendees:** [Names]

## Agenda

1. First topic
2. Second topic
3. Any other business

## Discussion

- Key point raised (and by whom, if it matters)
- Options considered

## Decisions

- Decision one
- Decision two

## Action items

| Action | Owner | Due |
|---|---|---|
| [Task] | [Name] | [Date] |
| [Task] | [Name] | [Date] |
`;

const REPORT = `# [Report Title]

## Executive summary

Two or three sentences a busy reader can stop at: what happened, why it matters, what you recommend.

## Background

Context and scope: what was looked at, over what period, and any limits on the findings.

## Findings

### Finding one

Evidence and examples. Keep paragraphs short; link out to sources rather than pasting raw material.

### Finding two

- Supporting point
- Supporting point

## Conclusion and recommendations

1. Recommendation one, with an owner
2. Recommendation two, with an owner
3. Recommendation three, with an owner
`;

export const TEMPLATES: DocTemplate[] = [
  { id: "blank", name: "Blank document", description: "Start from an empty page", title: "Untitled document", content: "# Untitled\n\nStart writing here. Use **bold**, *italic*, lists, and `code` — the cheatsheet is under the editor.\n" },
  { id: "letter", name: "Letter", description: "Formal letter ready to print or PDF", title: "Letter", content: LETTER },
  { id: "resume", name: "Résumé skeleton", description: "Headings and prompts for a CV", title: "Résumé", content: RESUME },
  { id: "meeting", name: "Meeting notes", description: "Agenda, decisions, action-table", title: "Meeting notes", content: MEETING },
  { id: "report", name: "Report / essay", description: "Summary, background, findings, recommendations", title: "Untitled report", content: REPORT },
];

export const DEFAULT_TEMPLATE = TEMPLATES[1]; // Letter — welcoming first-run content
