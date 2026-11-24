// Zero-token pre-triage of Discovered rows (house rule 22).

import test from "node:test";
import assert from "node:assert/strict";
import { eligibilityBlock, preTriage, residencyBlock, trackerKeys, urlKey } from "../../src/lib/pre-triage.mjs";

const tracker = trackerKeys([
  { company: "Upgrade", role: "AI Experience Engineer (Conversational AI)", url: "" },
  { company: "Acme", role: "Android Dev", url: "[ashby](https://jobs.ashbyhq.com/acme/123/?utm=x)" },
]);
const row = (role, location, extra = {}) => ({ url: "https://example.com/job/1", company: "Co", role, location, ...extra });
const PASS = { pass: true };
// A real posting body: hiring signals and the profile's stack.
const JD = "We are looking for a Senior Android Engineer to join our team. Responsibilities: build features in Kotlin and Jetpack Compose. Requirements: 5+ years of Android. ".repeat(2);
const reason = (role, location, jd) => preTriage(row(role, location), tracker, jd ? { text: jd } : null).reason ?? "pass";

test("passes target roles open to remote work from LATAM", () => {
  assert.deepEqual(preTriage(row("Android Engineer - Creative App", "Remote"), tracker), PASS);
  assert.deepEqual(preTriage(row("AI Developer", undefined), tracker), PASS);
  assert.deepEqual(preTriage(row("Senior AI Engineer", "Northern America, LATAM, Europe"), tracker), PASS);
  assert.deepEqual(preTriage(row("Senior Android Engineer", "Remote"), tracker, { text: JD }), PASS);
});

test("drops rows already in the tracker by URL or company and role", () => {
  assert.equal(preTriage(row("Android Dev", "Remote", { url: "https://jobs.ashbyhq.com/acme/123", company: "Other" }), tracker).reason, "already in tracker");
  assert.equal(preTriage(row("AI Experience Engineer (Conversational AI)", "Remote", { company: "upgrade" }), tracker).reason, "already in tracker");
});

test("not a job offer: candidates asking for work, in English and Spanish", () => {
  const selfPost = "I am iOS developer with 13 years of experience with iOS working on mostly streaming and e-commerce apps. I also build my own productivity app.";
  assert.match(reason(selfPost, ""), /^not a job posting \(candidate/);
  assert.match(reason("Busco trabajo como desarrollador Android", ""), /^not a job posting \(candidate/);
  assert.match(reason("Android Developer", "Remote", "Hola, soy desarrollador Android con 8 años de experiencia, disponible para proyectos freelance. Mi portafolio en el enlace."), /^not a job posting \(candidate/);
  assert.match(reason("Senior Android Engineer ".repeat(8), "Remote"), /^not a job posting/);
  assert.equal(reason("Flexibits / Android Software Engineer / Remote / Full-time", "Remote"), "pass");
});

test("not a job offer: people selling services, but a real posting that mentions services passes", () => {
  assert.equal(reason("Mobile App Developer", "Remote", "We offer mobile app development services for startups. Get a free quote today and launch in weeks."), "not a job posting (service offer)");
  assert.equal(reason("Desarrollador Android", "Remote", "Ofrecemos servicios de desarrollo de aplicaciones móviles. Cotiza tu proyecto con nosotros."), "not a job posting (service offer)");
  const agencyHiring = "Devsu provides software development services to clients in the US. We are looking for a Senior Android Engineer. Requirements: Kotlin, Compose. Our services team grows fast.";
  assert.equal(reason("Senior Android Engineer", "Remote", agencyHiring), "pass");
});

test("titles: AI gigs, non-dev roles, backend Java out; backend Kotlin, iOS and Flutter stay", () => {
  assert.equal(reason("AI Data Labeler", "Remote"), "not engineering (AI gig)");
  assert.equal(reason("Evaluador de IA", "Remote"), "not engineering (AI gig)");
  assert.equal(reason("Analista de Negocios Junior - Retail e IA (LLM)", "Remote"), "not a target role");
  assert.equal(reason("Principal Product Manager, Agentic AI", "Anywhere in the World"), "not a target role");
  assert.equal(reason("Office Coordinator", "Remote"), "not a target role");
  assert.equal(reason("Back-end Java Developer Semisenior", "Remote"), "backend Java");
  assert.equal(reason("Desarrollador Backend Java Semi Senior", "Chile"), "backend Java");
  assert.equal(reason("Backend Engineer (Kotlin)", "Remote"), "pass");
  assert.equal(reason("Senior iOS Engineer", "Remote"), "pass");
  assert.equal(reason("Senior Flutter/Dart Mobile Engineer", "Chile"), "pass");
});

test("house rule 10 on the location cell: a LATAM country list passes; limited elsewhere or on-site outside LATAM drops", () => {
  assert.equal(reason("Android Engineer, Luxury", "Mexico City, Mexico"), "pass");
  assert.equal(reason("Senior React Native Engineer", "Colombia"), "pass");
  assert.match(reason("Android Engineer", "Remote, US only"), /^location restricted/);
  assert.match(reason("Android Engineer", "Remote (EMEA)"), /^location restricted/);
  assert.match(reason("AI Engineer", "Mountain View, CA I Remote, Remote"), /^location restricted/);
  assert.match(reason("Android Engineer", "Sofia, Bulgaria"), /^location restricted/);
});

test("house rule 10 in the JD: only an explicit residency requirement that leaves El Salvador out drops", () => {
  assert.match(reason("Senior AI Engineer", "Remote", `${JD} Candidates must reside in Peru, Colombia or Bolivia.`), /^residency: "Candidates must reside in Peru, Colombia or Bolivia/);
  assert.equal(reason("Senior AI Engineer", "Remote", `${JD} You must reside in LATAM (El Salvador included).`), "pass");
  assert.equal(reason("Senior AI Engineer", "Remote", `${JD} Open to talent in Costa Rica or Colombia.`), "pass");
  assert.match(reason("Senior AI Engineer", "Remote", `${JD} Es requisito residir en Chile.`), /^residency/);
  assert.match(reason("Desarrollador Android", "Remote", `${JD} Debes residir en Colombia o México.`), /^residency/);
  assert.equal(reason("Desarrollador Android", "Remote", `${JD} Requisito: residir en Latinoamérica.`), "pass");
  assert.equal(residencyBlock("We hire anywhere. Our office is in Bogota."), null);
  assert.equal(residencyBlock("Our app serves residents of the United States and Canada."), null);
  assert.match(residencyBlock("This role is open to residents of the United States only.") ?? "", /United States only/);
});

test("house rule 10, '<places>-based ... only/required': the places before it decide; a preference or condition never drops", () => {
  assert.match(residencyBlock("Hi Folks, we're hiring. ***Argentina BASED RESOURCES ONLY***") ?? "", /Argentina BASED RESOURCES ONLY/);
  assert.match(residencyBlock("US-based candidates only.") ?? "", /US-based/);
  assert.match(residencyBlock("UK, Ireland or Germany based candidates only") ?? "", /Germany/);
  assert.match(residencyBlock("Brazil-based talent required.") ?? "", /Brazil/);
  assert.equal(residencyBlock("US-based candidates are preferred."), null);
  assert.equal(residencyBlock("US-based candidates must be able to overlap with PST."), null);
  assert.equal(residencyBlock("Our client is a US-based fintech."), null);
  assert.equal(residencyBlock("LATAM or US-based candidates only."), null);
  assert.equal(residencyBlock("Full-Stack Mobile Engineer | Contract | Fully Remote (SA-based)"), null);
});

test("titles: QA and plural AI gig titles drop, a remote Android Engineer passes", () => {
  assert.equal(reason("Senior Quality Engineering (QE) Engineer", "Remote"), "not a target role");
  assert.equal(reason("Salesforce QA Engineer - Health Cloud", "Remote"), "not a target role");
  assert.equal(reason("Quality Assurance Engineer, Mobile", "Remote"), "not a target role");
  assert.equal(reason("Personal Account Generalist Raters (Android Users)", "Remote"), "not engineering (AI gig)");
  assert.equal(reason("Senior Android Engineer", "Remote"), "pass");
});

test("stack in the JD: none of the profile's stack drops; a Spanish JD with it passes", () => {
  const backendOnly = "We are looking for a Senior Backend Engineer. Requirements: Java 17, Spring Boot, PostgreSQL, Kafka, microservices on AWS. Responsibilities: design REST APIs and data pipelines. ".repeat(2);
  assert.equal(reason("Senior Software Engineer", "Remote", backendOnly), "stack outside profile");
  const spanish = "Buscamos un desarrollador para el desarrollo de aplicaciones móviles. Requisitos: experiencia en equipos ágiles, pruebas y despliegue continuo. Responsabilidades: construir funcionalidades. ".repeat(2);
  assert.equal(reason("Desarrollador Senior", "Remote", spanish), "pass");
  const ai = "Buscamos ingeniero con experiencia en inteligencia artificial. Requisitos: Python, despliegue de modelos, evaluación y monitoreo. Responsabilidades: integrar soluciones en producción. ".repeat(2);
  assert.equal(reason("Ingeniero de Software", "Remote", ai), "pass");
});

test("pay: only a structured USD maximum below 4,000 a month drops", () => {
  const low = preTriage(row("Senior Android Engineer", "Remote"), tracker, { text: JD, salary: { max: 30000, currency: "USD", period: "year" } });
  assert.match(low.reason, /^pay below floor/);
  assert.deepEqual(preTriage(row("Senior Android Engineer", "Remote"), tracker, { text: JD, salary: { max: 90000, currency: "USD", period: "year" } }), PASS);
  assert.deepEqual(preTriage(row("Senior Android Engineer", "Remote"), tracker, { text: JD, salary: { max: 2000000, currency: "COP", period: "month" } }), PASS);
  assert.deepEqual(preTriage(row("Senior Android Engineer", "Remote"), tracker, { text: JD }), PASS);
});

test("urlKey reads markdown links and ignores query and trailing slash", () => {
  assert.equal(urlKey("[x](https://Jobs.Example.com/a/b/?q=1)"), "jobs.example.com/a/b");
  assert.equal(urlKey("local:jds/x.md"), "");
});

test("eligibilityBlock: US citizenship, green card, US clearance, US authorization without sponsorship and W-2 as requirements", () => {
  for (const text of [
    "Candidates must be a U.S. citizen.",
    "US citizenship is required for this role.",
    "Must hold an active TS/SCI clearance.",
    "Active Secret clearance required.",
    "You must be authorized to work in the United States without visa sponsorship.",
    "Green card holders only.",
    "W-2 only, no C2C.",
    "Requisito: ser ciudadano estadounidense.",
  ]) assert.ok(eligibilityBlock(text), text);
});

test("eligibilityBlock: negated, preferred, non-US clearances and non-US alternatives pass", () => {
  for (const text of [
    "No security clearance required.",
    "US citizenship is not required.",
    "Security clearance is a plus.",
    "Ability to obtain a US security clearance.",
    "Must hold UK SC clearance.",
    "Applicants must be authorized to work in the US or Canada without sponsorship.",
    "US citizens only, or remote from LATAM.",
    "As an American citizen you get benefits.",
  ]) assert.equal(eligibilityBlock(text), null, text);
});

test("preTriage runs the eligibility check only when the profile is not US-authorized", () => {
  const jd = { text: "We're hiring a Senior Android Engineer to build our Kotlin apps. Candidates must be a U.S. citizen." };
  const role = row("Senior Android Engineer", "Remote");
  assert.match(preTriage(role, tracker, jd, { usAuthorized: false }).reason, /^eligibility: "Candidates must be a U.S. citizen\."$/);
  assert.deepEqual(preTriage(role, tracker, jd, { usAuthorized: true }), PASS);
  assert.deepEqual(preTriage(role, tracker, jd, {}), PASS);
  assert.deepEqual(preTriage(role, tracker, jd), PASS);
});

test("profile-gated drops from the LinkedIn script: off by default, on when the profile asks", () => {
  const ON = { usAuthorized: false, skipJunior: true, onsiteOnlyIn: ["El Salvador"], blockedPlaces: ["india", "bangalore"] };
  const check = (role, location, jd, options = ON) => preTriage(row(role, location), tracker, { text: jd }, options).reason ?? "pass";

  // Junior titles.
  assert.equal(check("Junior Android Developer", "Remote", JD), "junior role");
  assert.equal(check("Junior Android Developer", "Remote", JD, {}), "pass");

  // US contract terms only when the profile is not US-authorized.
  const w2 = `${JD} This is a W2 position.`;
  assert.match(check("Android Engineer", "Remote", w2), /^US contract terms: "w2"$/);
  assert.equal(check("Android Engineer", "Remote", w2, { ...ON, usAuthorized: true }), "pass");

  // Hybrid or on-site as a requirement, unless remote is offered or the place is the user's country.
  const hybrid = `${JD} This is a hybrid role, three days a week in our Bogota office.`;
  // An empty location cell: a LATAM city there already drops the row (location restricted).
  assert.match(check("Android Engineer", "", hybrid), /^hybrid or on-site: "This is a hybrid role/);
  assert.equal(check("Android Engineer", "Bogota", JD), "location restricted (Bogota)");
  assert.equal(check("Android Engineer", "San Salvador, El Salvador", hybrid), "pass");
  assert.equal(check("Android Engineer", "Remote", `${JD} We work remote or hybrid, your choice.`), "pass");
  assert.equal(check("Android Engineer", "Remote", `${JD} You will build hybrid apps and onsite interviews happen online.`), "pass");
  // Real false positives from the pipeline (RevenueCat, Miratech, Parser): not the job's arrangement.
  for (const line of ["It also requires contributing to our hybrid SDKs.", "You will evolve hybrid React Native and native applications.", "A flexible and hybrid working environment."]) {
    assert.equal(check("Android Engineer", "", `${JD} ${line}`), "pass", line);
  }
  assert.match(check("Android Engineer", "", `${JD}\nModalidad: Híbrido (3 días en la oficina).`), /^hybrid or on-site/);
  assert.match(check("Android Engineer", "", `${JD}\nHybrid\n`), /^hybrid or on-site: "Hybrid"$/);
  assert.equal(check("Android Engineer", "Bogota", hybrid, { ...ON, onsiteOnlyIn: [] }), "pass");

  // Blocked places, unless the JD also names LATAM or an open scope.
  assert.equal(check("Android Engineer", "Remote", `${JD} Team based in Bangalore.`), "blocked place: bangalore");
  assert.equal(check("Android Engineer", "Remote", `${JD} Remote from LATAM or India.`), "pass");
  assert.equal(check("Android Engineer", "Remote", `${JD} Team based in Bangalore.`, { ...ON, blockedPlaces: [] }), "pass");
});

test("a region written in the title drops the row even with no location cell", () => {
  assert.equal(reason("Flutter Engineer (iOS)（APAC - Remote)", undefined), "region in title (apac)");
  assert.equal(reason("Senior Android Engineer, Asia & Pacific", undefined), "region in title (asia & pacific)");
  assert.equal(reason("Mobile Engineer - EMEA", undefined), "region in title (emea)");
  assert.equal(reason("Android Engineer (APAC or LATAM)", undefined), "pass");
  assert.equal(reason("Android Engineer, Pacific Time", undefined), "pass");
});

test("titles: off-target fields and stacks drop unless the title also names a profile stack", () => {
  assert.equal(reason("Java Fullstack Software Engineer (Spring Boot / Angular)", "Remote"), "stack outside profile (java)");
  assert.equal(reason("Java Developer / Mid (Remote)", "Remote"), "stack outside profile (java)");
  assert.equal(reason("Senior Data Engineer, Ads Data (AI Native)", "Remote"), "not a target role (data engineer)");
  assert.equal(reason("Godot Game Developer, Part-Time AI Game Development", "Worldwide"), "not engineering (AI gig)");
  assert.equal(reason("Godot Game Developer", "Worldwide"), "not a target role (godot)");
  assert.equal(reason("Senior Mechanical Design Engineer, AI Evaluation", "Remote"), "not engineering (AI gig)");
  assert.equal(reason("Machine Learning Engineer", "Remote"), "not a target role (machine learning engineer)");
  assert.equal(reason("AI/ML Engineer", "Remote"), "pass");
  assert.equal(reason("Backend Engineer (Ruby), AI Engineering: AI Catalog", "Remote"), "stack outside profile (ruby)");
  assert.equal(reason("Senior Full Stack Engineer (.NET/React) - AI Services", "Remote"), "stack outside profile (.net)");
  assert.equal(reason("Senior Kotlin Android Developer (Java)", "Remote"), "pass");
  assert.equal(reason("Associate Applied (AI) Value Engineer (DACH)", undefined), "region in title (dach)");
  assert.equal(reason("Senior Java/Kotlin Android Developer", "Remote"), "pass");
  assert.equal(reason("Senior AI Engineer (Python/TypeScript)", "Remote"), "pass");
});

test("with the profile's authorized places, a LATAM country cell that leaves them out drops", () => {
  const options = { onsiteOnlyIn: ["El Salvador"] };
  const gated = (location) => preTriage(row("Senior Android Engineer", location), tracker, null, options).reason ?? "pass";
  assert.equal(gated("Mexico"), "location restricted (Mexico)");
  assert.equal(gated("Costa Rica (Remote)"), "location restricted (Costa Rica (Remote))");
  assert.equal(gated("Vicente López, Buenos Aires, Argentina"), "location restricted (Vicente López, Buenos Aires, Argentina)");
  assert.equal(gated("Latin America"), "pass");
  assert.equal(gated("Remote (US/CAN/LATAM)"), "pass");
  assert.equal(gated("San Salvador, El Salvador"), "pass");
  assert.equal(preTriage(row("Senior Android Engineer", "Mexico"), tracker, null, { onsiteOnlyIn: ["Mexico"] }).reason ?? "pass", "pass");
});

test("residency in the JD: a place right before only, or only in or from a place", () => {
  assert.match(residencyBlock("Location: Mexico only.") ?? "", /Mexico only/);
  assert.match(residencyBlock("Remote (Costa Rica only)") ?? "", /Costa Rica/);
  assert.match(residencyBlock("We hire only in Brazil.") ?? "", /Brazil/);
  // A pay band per country is not a residency limit (SecurityScorecard).
  assert.equal(residencyBlock("For candidates based in Canada, the estimated total compensation range is $400,000-$500,000 CAD."), null);
  assert.equal(preTriage(row("Senior AI Solutions Engineer", "Remote AMER, EMEA"), tracker, null, { onsiteOnlyIn: ["El Salvador"] }).reason ?? "pass", "pass");
  assert.match(residencyBlock("Solo para personas que viven en Colombia.") ?? "", /Colombia/);
  assert.equal(residencyBlock("Remote, LATAM only."), null);
  assert.equal(residencyBlock("Interviews are held only in English."), null);
  assert.equal(residencyBlock("We only hire senior engineers. Our office is in Mexico City."), null);
});

test("founder and C-level titles are not engineering roles", () => {
  for (const title of ["Applied AI Co-Founder / CEO (100 % remote)", "Applied AI Co-Founder / COO", "Founder, AI Engineer", "CMO and AI Developer"]) {
    assert.equal(reason(title, "Remote"), "not a target role", title);
  }
  // A founding engineer is an engineering role.
  assert.equal(reason("Founding AI Engineer", "Remote"), "pass");
});

test("titles in portals.yml title_filter.negative are dropped, with the scanner's word: and a + b rules", () => {
  const negativeTitles = ["word:Intern", "Research Scientist", "word:PhD", "Annotat", "word:AI + word:Wizard"];
  const verdict = (title) => preTriage(row(title, "Remote"), tracker, null, { negativeTitles }).reason ?? "pass";
  assert.equal(verdict("Research Scientist, AI Engineer"), "not a target role (Research Scientist)");
  assert.equal(verdict("AI Engineer (PhD preferred)"), "not a target role (PhD)");
  // An "a + b" entry needs both words in the title.
  assert.equal(verdict("AI Wizard Engineer"), "not a target role (AI + word:Wizard)");
  assert.equal(verdict("Wizard Engineer"), "pass");
  // word: needs a whole word: "Internal Tools" is not an intern.
  assert.equal(verdict("AI Engineer, Internal Tools"), "pass");
  // Without the list nothing changes.
  assert.equal(preTriage(row("Research Scientist, AI Engineer", "Remote"), tracker).reason ?? "pass", "pass");
});
