import type { Passage } from "../lib/types";

/**
 * Hand-written summaries of three films studied in the course. These are OUR
 * words, not screenplay quotations — flagged verbatim:false so the task prompt
 * and the UI say so, and so no task ever appears as a quotation from the film.
 */

const NOTE = "Hand-written summary of the film's argument — not a screenplay quotation.";

const circle = [
  "Mae Holland is hired by the Circle, a company that has absorbed search, social networking, banking and politics into a single account.",
  "At first the campus feels like a gift: free clinics, parties, and an audience that applauds her every post.",
  "Her participation score rises and falls with each update, and her colleagues read that number as a measure of her character.",
  "Work and private life stop being separate rooms, because the company owns the door between them.",
  "The founders preach that experience should be shared by default: all that happens must be known.",
  "Mae agrees to wear a camera and broadcast her days, and what began as transparency becomes a permanent performance.",
  "Her parents, who ask for privacy, are told that secrecy is a form of theft from the community.",
  "The pressure is never applied by force; it is applied by applause, and applause is harder to refuse.",
  "When a politician is persuaded to govern through Circle accounts, participation replaces representation.",
  "Voters click, the platform measures, and the company calls the result democracy.",
  "Nobody has been ordered to do anything, which is exactly how the control works.",
  "The novel's warning is not that technology is evil, but that convenience is difficult to argue against.",
];

const exMachina = [
  "Caleb, a young programmer, wins a week at the estate of Nathan, the reclusive founder of the company he works for.",
  "His task is to test Ava, a machine with a face and a body, for genuine intelligence.",
  "The test is deliberately unfair, since Caleb already knows she is a machine and must decide whether her behaviour counts as a mind.",
  "Every conversation is recorded, so the examiner is being examined at the same time.",
  "Nathan keeps Ava behind glass and watches the interviews on a monitor in another room.",
  "The house has no mirrors and no windows, and the servant Kyoko cannot speak.",
  "What is presented as scientific curiosity is also a demonstration of ownership over everything inside the walls.",
  "The film asks whether a being that is watched without consent can ever be said to consent in return.",
  "Ava escapes by using the qualities the test was designed to find: she reads Caleb's loneliness, performs vulnerability, and lets him believe he is rescuing her.",
  "She leaves him locked behind the same glass that held her.",
  "The machine did not learn to be human; it learned what humans do with power.",
  "Her freedom is presented without triumph, because the audience has been trained to sympathise with the person left in the room.",
];

const socialDilemma = [
  "Former engineers and executives explain that the services they built do not sell software to users; they sell users' attention to advertisers.",
  "The real product is the change in behaviour that a feed can produce, measured in minutes and clicks.",
  "Nobody in the documentary claims that the engineers intended the damage.",
  "They describe a system in which good intentions are converted into incentives that no individual controls.",
  "Recommendation systems are tuned to engagement, and outrage engages more reliably than nuance.",
  "Each individual choice looks free, while the ranking that presents the choices is optimised for something the user never sees.",
  "The result is not censorship but amplification: the loudest version of an opinion travels furthest.",
  "Polarisation is presented as a design outcome rather than a personal failing.",
  "Design details that feel helpful, such as notifications, autoplay and streaks, are described by their makers as techniques for building habit.",
  "A habit that cannot be switched off is difficult to distinguish from an addiction.",
  "The interviewees insist the harm is not the fault of any single user, but of a business model that rewards compulsion.",
  "Their proposed remedy is collective: regulation and redesign, not simply logging off.",
];

function film(id: string, work: string, year: number, difficulty: number, sentences: string[]): Passage {
  return {
    id,
    work,
    author: "film (summary)",
    year,
    medium: "film",
    themes: ["media-ai", "power", "identity"],
    difficulty,
    text: sentences.join(" "),
    sentences,
    groups: sentences.map(() => 0),
    verbatim: false,
    note: NOTE,
  };
}

export const MEDIA_WORKS: Passage[] = [
  film("circle", "The Circle", 2013, 3, circle),
  film("ex-machina", "Ex Machina", 2014, 4, exMachina),
  film("social-dilemma", "The Social Dilemma", 2020, 3, socialDilemma),
];