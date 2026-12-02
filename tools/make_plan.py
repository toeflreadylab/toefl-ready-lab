#!/usr/bin/env python3
"""Generate the master content plan: a unique topic allocation for tests 2-50.

Writes content_source/master_plan.json and content_source/test_NNN/brief.json.
Every academic topic, writing prompt and speaking topic is used exactly once across the
50 tests, so no passage or prompt can repeat. Test 1 was written by hand as the reference;
its topics are excluded below. Deterministic: re-running produces the same plan.
"""
import json
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "content_source"

ACADEMIC = {
    "biology": "how octopuses change color; why leaves change color in autumn; seed dispersal by animals; how vaccines train the immune system; the role of fungi in forests; echolocation in bats; why some birds migrate at night; coral reef symbiosis; how plants sense gravity; hibernation and torpor; the nitrogen cycle; ant colony division of labor; bioluminescence in the deep sea; how the heart pumps blood; pollination by bats and moths; why zebras have stripes; regeneration in salamanders; the gut microbiome; photosynthesis in desert plants; how spiders make silk",
    "ecology": "invasive species on islands; wolves and trophic cascades; mangrove forests as coastal protection; ecological succession after fire; wetlands as natural filters; keystone species; urban wildlife adaptation; pollinator decline; kelp forest ecosystems; soil erosion and cover crops; rewilding projects; the edge effect in fragmented forests; carrying capacity; peatlands and carbon storage; coral bleaching; the role of scavengers; freshwater mussels as filters; beaver dams and landscapes; grassland fire ecology; island biogeography",
    "astronomy": "why the Moon has phases; how stars are born; the life cycle of the Sun; what causes the seasons; how astronomers find exoplanets; the rings of Saturn; comets and their tails; why Mars is red; black holes and event horizons; the Kuiper belt; solar eclipses; how telescopes collect light; tides and the Moon; the search for water on Europa; meteor showers; light pollution and astronomy; the Milky Way's shape; why Venus is so hot; the cosmic distance ladder; auroras and the solar wind",
    "geology": "how caves form in limestone; the rock cycle; how fossils form; volcano types; glaciers carving valleys; how sand dunes move; geysers and hot springs; how diamonds form; earthquake waves; river deltas; soil formation; the formation of the Himalayas; sinkholes; ice cores as climate records; how islands form from hotspots; meteorite craters; coastal erosion; mineral crystals; groundwater and aquifers; permafrost",
    "climate and weather": "how hurricanes form; the jet stream; El Nino; why deserts form near mountains; lightning; the greenhouse effect; monsoons; fog formation; how hail forms; ocean currents and climate; sea breezes; the urban rain effect; tornado formation; ice ages; cloud types; the ozone layer; drought and tree rings; snowflake formation; trade winds and sailing; microclimates in valleys",
    "psychology": "the placebo effect; short-term versus long-term memory; confirmation bias; the bystander effect; how habits form; attention and multitasking; intrinsic and extrinsic motivation; the Stroop effect; classical conditioning; sleep and memory consolidation; first impressions; decision fatigue; the growth mindset; childhood language acquisition; the anchoring effect; flow states; false memories; emotional intelligence; the mere exposure effect; cognitive dissonance",
    "sociology": "social norms; urbanization and community; the third place; social mobility; how rumors spread; group conformity; the digital divide; rites of passage; volunteering and social capital; changing family structures; subcultures; the sociology of fashion; migration networks; time use across cultures; bureaucracy; role conflict; the sharing economy; neighborhood change; social institutions; generational labels",
    "economics": "supply and demand; inflation; comparative advantage; the tragedy of the commons; why prices end in ninety-nine; public goods; the gig economy; barter and the origin of money; economies of scale; price elasticity; minimum wage debates; behavioral nudges; the paradox of choice; network effects; microfinance; why cities specialize; externalities; the sunk cost fallacy; game theory basics; creative destruction",
    "history": "the Silk Road; the invention of paper; Roman aqueducts; the spice trade; the history of the calendar; medieval guilds; the agricultural revolution in Britain; ancient Egyptian writing; the first public libraries; the history of the bicycle; the telegraph; Polynesian navigation; the Erie Canal; the history of time zones; medieval universities; the Columbian exchange of crops; the history of maps; lighthouses; ancient Greek theaters; the postal service",
    "archaeology": "radiocarbon dating; cave paintings; Stonehenge; the Rosetta Stone; underwater archaeology; pottery as evidence; Machu Picchu; the terracotta army; ancient trash heaps; experimental archaeology; satellite archaeology; the Indus Valley cities; early bread making; obsidian trade routes; the Antikythera mechanism; bog preservation; ancient dental evidence; Gobekli Tepe; tree-ring dating; early musical instruments",
    "anthropology": "gift exchange; kinship terms; oral storytelling traditions; the origins of cooking; nomadic herding; food taboos; the domestication of dogs; tool use among early humans; body language across cultures; markets and bargaining; coming-of-age ceremonies; traditional navigation; cultural diffusion; ethnographic fieldwork; clothing and identity; the origins of music; hospitality customs; hunter-gatherer diets; folk medicine; play in childhood",
    "linguistics": "how languages borrow words; language families; sign languages; why languages die; pidgins and creoles; how children learn grammar; writing systems; the origin of the alphabet; dialects and accents; bilingual brains; how new words are formed; tone languages; language and color terms; whistled languages; the history of English spelling; politeness in language; slang; constructed languages; reading direction; language revitalization",
    "art history": "perspective in Renaissance painting; Impressionism; the invention of oil paint; Japanese woodblock prints; cave art pigments; stained glass windows; portrait photography's effect on painting; public murals; Art Nouveau; pointillism; the Bauhaus school; Greek pottery painting; landscape painting; mosaics; street art; the color blue in art; sculpture casting in bronze; still life painting; calligraphy; art restoration",
    "music": "how string instruments make sound; the origins of jazz; musical notation; the piano's invention; rhythm and the brain; folk songs and oral tradition; the orchestra's sections; the blues scale; why music evokes emotion; the phonograph; drumming traditions; opera's beginnings; perfect pitch; film scores; the human voice; minimalism in music; the guitar's history; work songs; tuning systems; birdsong and music",
    "architecture": "Gothic cathedrals and flying buttresses; the Roman arch; skyscrapers and steel frames; passive solar design; Japanese timber joinery; the dome of the Pantheon; green roofs; adobe building; suspension bridges; vernacular architecture; earthquake-resistant buildings; the Crystal Palace; natural ventilation; Frank Lloyd Wright's organic architecture; stilt houses; city grids; the elevator and tall buildings; lighthouses' design; acoustic design of concert halls; adaptive reuse of factories",
    "literature": "the rise of the novel; oral epics; the sonnet; fables; the unreliable narrator; science fiction's origins; haiku; detective fiction; fairy tale patterns; the Gothic novel; magical realism; the hero's journey; satire; epistolary novels; stream of consciousness; children's literature; the short story; translation challenges; allegory; serialized fiction",
    "philosophy": "the Socratic method; the ship of Theseus; utilitarianism; free will; the social contract; skepticism; Stoicism; thought experiments; empiricism and rationalism; the problem of induction; virtue ethics; personal identity; the trolley problem; logic and fallacies; aesthetics and beauty; Occam's razor; the philosophy of science; existentialism; the veil of ignorance; Zeno's paradoxes",
    "physics": "why the sky is blue; how rainbows form; sound waves and pitch; friction; how airplanes fly; magnetism; the Doppler effect; heat transfer; why ice floats; pendulums; static electricity; lenses and focus; surface tension; resonance; the speed of light measurement; buoyancy; simple machines; energy conservation; superconductors; how microwaves heat food",
    "chemistry": "why metals rust; how soap cleans; the periodic table's organization; fermentation; catalysts; why salt melts ice; acids and bases; how batteries work; plastics and polymers; fireworks colors; carbon's forms; water's unusual properties; the chemistry of baking; crystallization; how glue sticks; distillation; ozone formation; the discovery of oxygen; food preservation; chromatography",
    "technology": "how GPS works; the barcode; the history of the internet; fiber optics; 3D printing; QR codes; touchscreens; the refrigerator's impact; how search engines rank pages; the transistor; solar panels; noise-cancelling headphones; the shipping container; digital photography; the elevator safety brake; radar; the zipper; desalination; e-ink displays; the microwave oven's discovery",
    "computer science": "algorithms in everyday life; how data compression works; encryption basics; machine learning; binary numbers; the first programmers; computer viruses; how databases organize information; error-correcting codes; open-source software; the Turing test; cloud computing; recommendation systems; pixels and digital images; passwords and security; early mechanical computers; crowdsourcing; simulations in science; the user interface; bugs and debugging",
    "medicine and health": "how antibiotics were discovered; the circadian rhythm; why we need sleep; handwashing and hospitals; how anesthesia changed surgery; vitamins; X-rays; the history of vaccination; blood types; how exercise affects the brain; allergies; public sanitation; the stethoscope; hydration and performance; how painkillers work; epidemiology and maps; prosthetic limbs; posture and screens; medical imaging; herd immunity",
    "environmental science": "plastic in the oceans; renewable energy storage; recycling aluminum; air quality in cities; composting; water scarcity; deforestation; sustainable fishing; noise pollution; the carbon footprint of food; wind farms; microplastics; electric vehicles; dams and rivers; acid rain; light pollution and wildlife; environmental impact assessments; reforestation; geothermal energy; circular economy",
    "geography": "why cities grow near rivers; time zones and longitude; map projections; the Sahara's past; population density; natural harbors; river basins; the Great Rift Valley; fjords; land reclamation in the Netherlands; mountain passes and trade; oasis towns; the Ring of Fire; megacities; the Amazon basin; archipelago nations; canals; the Arctic sea routes; rain shadows; coastal fog deserts",
    "education": "the history of the lecture; learning styles debate; standardized testing origins; the Montessori method; apprenticeships; peer tutoring; homework research; the kindergarten movement; distance learning history; bilingual education; note-taking methods; formative feedback; literacy campaigns; project-based learning; the testing effect; school start times; museum education; vocational training; mentoring; libraries as learning spaces",
    "business and marketing": "brand loyalty; the assembly line; franchising; market research; the history of advertising; supply chains; product life cycles; pricing strategies; customer reviews; the rise of supermarkets; packaging design; just-in-time production; cooperatives; entrepreneurship; crowdfunding; corporate social responsibility; word-of-mouth marketing; loyalty programs; remote teams; negotiation basics",
    "agriculture and food science": "crop rotation; terraced farming; the history of the potato; irrigation systems; vertical farming; seed banks; the domestication of rice; beekeeping; aquaculture; food fermentation traditions; soil health; greenhouse growing; the Green Revolution; drought-resistant crops; the history of tea; cold storage and trade; cocoa cultivation; pasture rotation; the olive tree; salt in history",
    "zoology": "how elephants communicate; penguin huddling; the migration of monarch butterflies; tool use in crows; why cats purr; dolphin sleep; camouflage in cuttlefish; the navigation of sea turtles; why flamingos are pink; giraffe necks; cooperative hunting in orcas; the hearing of owls; salmon returning home; chameleon tongues; the social life of meerkats; how geckos climb walls; whale songs; play behavior in animals; termite mounds; the long sleep of sloths",
}

EXCLUDE = set()  # Test 1 topics are simply not in the lists above.

EMAILS = [
    "ask a professor for an extension on an assignment after a family obligation",
    "report a problem with heating in your residence room to the housing office",
    "ask the library to reconsider an overdue fine you think is a mistake",
    "ask a professor for a recommendation letter for a summer internship",
    "invite a guest speaker from a local company to talk to your student club",
    "tell your group members you must change the meeting time and suggest alternatives",
    "ask the registrar about switching from one course section to another",
    "apologize to a professor for a late submission caused by a technical problem and ask what to do",
    "request information about a part-time job at the campus bookstore",
    "complain politely to the campus cafeteria about limited vegetarian options and suggest changes",
    "ask a classmate you do not know well to share notes from a lecture you missed",
    "ask your academic advisor for an appointment to discuss changing your major",
    "respond to an invitation to present at a student research fair, accepting and asking questions",
    "tell a landlord about a broken appliance and ask when it will be fixed",
    "ask the IT help desk for help because you cannot access the course website",
    "ask a professor whether you can join a course that is already full",
    "suggest to the student union that the study lounge stay open later during exams",
    "ask the financial aid office about a delay in your scholarship payment",
    "ask a lab supervisor for permission to use equipment outside normal hours",
    "decline an invitation to join a committee and suggest another person",
    "ask the international student office about documents needed for a work permit",
    "inform a professor that there may be an error in your exam grade and ask for a review",
    "ask a campus gym manager about starting a beginners' yoga group",
    "thank a professor for help with a project and ask a follow-up question about further reading",
    "ask a roommate to agree on rules about noise and guests",
    "request a refund from the campus bookstore for a textbook bought by mistake",
    "ask a company about the status of your internship application",
    "ask the residence manager for permission to stay in residence during the winter break",
    "propose a volunteer tutoring program to the director of a community center",
    "ask a professor to clarify the requirements of a group presentation",
    "tell the campus transport office about a recurring problem with the shuttle bus schedule",
    "ask a teaching assistant for extra help before a midterm",
    "ask the organizers of a conference whether student discounts or volunteer places are available",
    "explain to a club president why you must step down from your role and offer to help in the transition",
    "ask a department secretary how to book a room for a student event",
    "ask a professor for feedback on a draft before the final deadline",
    "report a lost item to campus security and describe it",
    "ask the editor of the student newspaper about writing an article",
    "request accommodation from the exam office because two of your exams are at the same time",
    "ask a neighbor in your apartment building to help solve a shared problem with recycling bins",
    "ask a former supervisor to be a reference for a job application",
    "tell a professor you will miss a class for a competition and ask how to keep up",
    "ask the campus health center how to transfer your medical records",
    "suggest improvements to the orientation program to the dean of students",
    "ask a museum education officer about arranging a group visit for your class",
    "ask a professor about joining their research project as an assistant",
    "ask the parking office to cancel a ticket you believe was issued unfairly",
    "write to the leader of a study group to propose a new way of organizing the sessions",
    "ask the library about reserving a group room and borrowing a projector for a presentation rehearsal",
    "tell the housing office you want to change rooms and explain why",
]

DISCUSSIONS = [
    ("Urban Studies", "whether cities should make public transport free"),
    ("Business Ethics", "whether companies should be allowed to advertise to young children"),
    ("Environmental Policy", "whether individuals or governments bear more responsibility for reducing waste"),
    ("Media Studies", "whether social media has improved or harmed the quality of public discussion"),
    ("Psychology of Learning", "whether grades motivate students or reduce their interest in learning"),
    ("Public Health", "whether governments should tax sugary drinks"),
    ("Sociology of Work", "whether a four-day working week would benefit society"),
    ("Education Policy", "whether universities should require all students to study a foreign language"),
    ("Technology and Society", "whether schools should ban smartphones during the school day"),
    ("Economics of Culture", "whether governments should fund museums and the arts"),
    ("Tourism Management", "whether popular tourist sites should limit visitor numbers"),
    ("Developmental Psychology", "whether competitive sports are good for young children"),
    ("Political Science", "whether voting should be compulsory"),
    ("Marketing", "whether influencer marketing is more honest or less honest than traditional advertising"),
    ("Urban Planning", "whether city centers should be closed to private cars"),
    ("Computer Ethics", "whether people should have the right to have their online data deleted"),
    ("History of Science", "whether scientific discoveries are mainly the work of individuals or of teams"),
    ("Linguistics", "whether a single global language would be good for the world"),
    ("Environmental Science", "whether zoos help or harm wildlife conservation"),
    ("Higher Education", "whether first-year students should be required to live on campus"),
    ("Economics", "whether remote work should remain the norm for office jobs"),
    ("Nutrition Science", "whether schools should teach cooking as a required subject"),
    ("Sociology", "whether a gap year before university is valuable"),
    ("Management", "whether leaders are born or made"),
    ("Art and Society", "whether public money should be spent on public art"),
    ("Education Technology", "whether online courses can replace classroom teaching"),
    ("Environmental Economics", "whether rich countries should pay poorer ones to protect forests"),
    ("Cultural Anthropology", "whether globalization makes cultures more alike"),
    ("Philosophy of Technology", "whether automation will create more jobs than it destroys"),
    ("Communication Studies", "whether people communicate better or worse because of texting"),
    ("Library Science", "whether printed books still matter in a digital age"),
    ("Sports Science", "whether professional athletes are overpaid"),
    ("Consumer Behavior", "whether buying second-hand goods should be encouraged over buying new"),
    ("Astronomy and Society", "whether space exploration is worth its cost"),
    ("Architecture", "whether old buildings should be preserved or replaced"),
    ("Child Development", "whether children should receive pocket money for household chores"),
    ("Journalism", "whether news should be free to read online"),
    ("Agricultural Science", "whether people should eat mainly locally produced food"),
    ("Psychology", "whether multitasking is a useful skill or a myth"),
    ("Public Policy", "whether public libraries should receive more funding than sports facilities"),
    ("Entrepreneurship", "whether it is better to work for a large company or start your own business"),
    ("Education", "whether homework should be abolished in primary school"),
    ("Ethics", "whether it is acceptable to keep animals as pets"),
    ("Data Science", "whether algorithms should be used to help make hiring decisions"),
    ("Sociology of Education", "whether university should be free for all students"),
    ("Health Sciences", "whether employers should be responsible for employees' health and fitness"),
    ("Energy Policy", "whether nuclear power should be part of the response to climate change"),
    ("Film Studies", "whether streaming services have been good for cinema"),
    ("Transportation Studies", "whether self-driving cars should be allowed on public roads"),
    ("Human Geography", "whether people are better off living in large cities or small towns"),
]

INTERVIEWS = [
    "Food and cooking", "Daily routines", "Travel experiences", "Friendship", "Hobbies and free time",
    "Reading habits", "Sports and exercise", "Music in everyday life", "Living with roommates", "Using public transport",
    "Shopping habits", "Part-time work", "Learning languages", "Online learning", "Social media use",
    "Managing time", "Volunteering", "Choosing a career", "City life and country life", "Teamwork",
    "Money and saving", "Health and sleep", "News and information", "Museums and culture", "Environmental habits",
    "Technology at home", "Giving presentations", "Mentors and role models", "Handling stress", "Making decisions",
    "Campus facilities", "Creativity", "Traditions and festivals", "Neighbors and community", "Advertising",
    "Lifelong learning", "Leadership", "Competition and cooperation", "Working from home", "Scientific research",
    "Privacy online", "Globalization and culture", "Artificial intelligence in daily life", "Consumer choices and ethics", "The future of cities",
    "Success and failure", "Risk-taking", "Public speaking and persuasion", "Generational differences", "The purpose of university",
]

REPEATS = [
    "a new employee at the campus bookstore listening to the manager",
    "a participant in a chemistry lab safety briefing listening to the lab instructor",
    "a new member at the campus gym listening to a fitness trainer",
    "a visitor on a guided tour of a science museum listening to the guide",
    "a new resident at a move-in day listening to the residence assistant",
    "a volunteer at a campus food bank listening to the coordinator",
    "a student at a computer lab orientation listening to the technician",
    "a new barista at the campus cafe listening to the supervisor",
    "a participant in a campus walking tour listening to the student guide",
    "a new member of a cycling club listening to the ride leader",
    "a student at a first-aid workshop listening to the trainer",
    "a helper at a student art exhibition listening to the curator",
    "a new assistant in a biology greenhouse listening to the head gardener",
    "a student in a photography workshop listening to the instructor",
    "a volunteer at a community garden listening to the organizer",
    "a new member of the student radio station listening to the producer",
    "a participant in a cooking class listening to the chef",
    "a new worker at the campus mail room listening to the supervisor",
    "a student at a career fair briefing listening to the event coordinator",
    "a new member of a hiking club listening to the trip leader before a hike",
    "a volunteer at a marathon water station listening to the race official",
    "a student in a public-speaking workshop listening to the coach",
    "a new note-taker for the accessibility office listening to the coordinator",
    "a helper at a book fair listening to the organizer",
    "a new assistant at an archaeology dig listening to the site director",
    "a participant in a pottery class listening to the teacher",
    "a student usher at a campus theater listening to the house manager",
    "a new tutor at the writing center listening to the director",
    "a volunteer at an animal shelter listening to the staff member",
    "a participant in a sailing lesson listening to the instructor",
    "a new research assistant in a psychology lab listening to the lab manager",
    "a student at a library research workshop listening to the librarian",
    "a helper at a science fair for children listening to the organizer",
    "a new member of a debate team listening to the captain",
    "a volunteer at a beach clean-up listening to the team leader",
    "a new employee at a campus print shop listening to the manager",
    "a participant in a bicycle repair workshop listening to the mechanic",
    "a student at an exam invigilation briefing listening to the chief invigilator",
    "a volunteer guide at an open day listening to the admissions officer",
    "a new assistant in a geology rock lab listening to the technician",
    "a participant in an astronomy night listening to the observatory guide",
    "a helper at a campus recycling drive listening to the sustainability officer",
    "a new member of a film society listening to the projectionist",
    "a student moving into a shared office listening to the building manager",
    "a participant in a kayaking trip listening to the guide",
    "a new volunteer at a hospital reception desk listening to the supervisor",
    "a student in a woodworking shop induction listening to the technician",
    "a volunteer at an international students' welcome event listening to the organizer",
    "a new assistant at a university archive listening to the archivist",
    "a participant in a field ecology trip listening to the professor",
]

CONV_SETTINGS = [
    "two students in a residence kitchen", "student and professor in office hours", "student and librarian",
    "student and academic advisor", "two classmates after a lecture", "student and IT help desk worker",
    "student and housing officer", "customer and bank clerk", "two lab partners", "student and teaching assistant",
    "student and cafeteria manager", "two friends planning a trip", "student and bookstore clerk",
    "student and campus security officer", "tenant and landlord", "student and career counselor",
    "two members of a student club", "customer and pharmacist", "student and gym receptionist",
    "student and registrar's assistant", "two students at a bus stop", "student and museum guide",
    "patient and clinic receptionist", "student and print shop employee", "two roommates",
    "student and financial aid officer", "customer and phone shop employee", "student and coach",
    "two students in a study group", "student and department secretary", "passenger and train station agent",
    "student and internship supervisor", "two volunteers at an event", "customer and bicycle mechanic",
    "student and exchange program coordinator",
]
CONV_TWISTS = [
    "a scheduling conflict that needs a compromise", "a misunderstanding about a rule or deadline", "a request that is first refused, then an alternative is offered",
    "one speaker changes their mind after new information", "a problem with a payment or fee", "something is missing or lost",
    "a plan must change because of unexpected news", "one speaker asks for advice and gets an unexpected suggestion", "a mistake that has to be corrected",
    "a choice between two options with different advantages", "a favor is asked and conditions are attached", "a complaint handled politely",
    "equipment or a system that is not working", "a recommendation is requested", "one speaker is reluctant and is persuaded",
    "a deadline that turns out to be different from what was assumed", "a shortage (rooms, places, copies) and a waiting list", "a surprise opportunity",
    "a disagreement about how to divide work", "an appointment that has to be rearranged",
]
ANN_SETTINGS = [
    "a professor at the start of a lecture", "a campus radio bulletin", "a residence hall loudspeaker", "a library public address system",
    "a tour guide before a museum visit", "a lab instructor before an experiment", "a train station announcement", "an airport gate announcement",
    "a student union event host", "a campus gym announcement", "a conference organizer at an opening session", "a bookstore announcement",
    "a voicemail from a department office", "a campus shuttle driver", "a sports coach before practice", "a theater house manager before a performance",
    "a cafeteria announcement", "an exam invigilator before an exam", "a club president at a meeting", "a campus safety officer",
    "a career center workshop leader", "a field trip leader on a bus", "a swimming pool lifeguard", "an orientation leader to new students",
    "a department secretary over an intercom",
]
ANN_TWISTS = [
    "a change of time or place with a reason", "a temporary closure and an alternative", "a new rule with an exception",
    "an upcoming event with conditions for joining", "a deadline reminder with consequences", "a safety instruction with a specific requirement",
    "a service disruption and what to do", "a correction of earlier information", "an opportunity with limited places",
    "a procedure that listeners must follow step by step",
]
DAILY_SUBJECTS = [
    ("notice", "a change to opening hours"), ("email", "confirmation of a booking with one condition"), ("text_messages", "friends rearranging a meeting"),
    ("schedule", "a weekly timetable of club activities"), ("advertisement", "a room for rent near campus"), ("social_post", "a lost-and-found post"),
    ("memo", "a new procedure for staff or volunteers"), ("webpage", "an FAQ about a campus service"), ("receipt", "a purchase with a return policy"),
    ("instructions", "how to use a shared machine"), ("menu", "a cafe menu with special offers"), ("flyer", "a workshop or event"),
    ("notice", "a temporary closure for repairs"), ("email", "a reminder about a deadline or renewal"), ("text_messages", "roommates dividing chores"),
    ("schedule", "a shuttle bus or ferry timetable"), ("advertisement", "a part-time job opening"), ("social_post", "an event recommendation or review"),
    ("memo", "a change of meeting arrangements"), ("webpage", "rules for borrowing equipment"), ("receipt", "an order confirmation with delivery details"),
    ("instructions", "steps to register or apply for something"), ("menu", "a catering order form with conditions"), ("flyer", "a sale or fundraising event"),
    ("notice", "new rules for a shared space"), ("email", "a reply to a complaint or request"), ("text_messages", "classmates coordinating a project"),
    ("schedule", "exam or tutoring session times"), ("advertisement", "a service offered by a student (tutoring, repairs)"), ("social_post", "a question to a community group with replies"),
    ("webpage", "a product or service comparison"), ("instructions", "safety or care instructions"), ("flyer", "a call for volunteers"),
    ("email", "an invitation with a request to reply"), ("notice", "a policy about fees or fines"), ("text_messages", "a customer and a seller arranging a pickup"),
]


def interleave(academic):
    """Round-robin through disciplines so consecutive topics come from different fields."""
    rng = random.Random(2026)
    pools = {}
    for disc, s in academic.items():
        items = [t.strip() for t in s.split(";") if t.strip()]
        rng.shuffle(items)
        pools[disc] = items
    order = list(pools)
    rng.shuffle(order)
    out = []
    while any(pools.values()):
        for disc in order:
            if pools[disc]:
                out.append({"discipline": disc, "topic": pools[disc].pop()})
    return out


def main():
    rng = random.Random(21012026)
    topics = interleave(ACADEMIC)
    need = 49 * 11
    if len(topics) < need:
        raise SystemExit(f"need {need} academic topics, have {len(topics)}")
    emails = EMAILS[:]
    discs = DISCUSSIONS[:]
    ivs = INTERVIEWS[:]            # ordered roughly from concrete to abstract: keep order = difficulty
    reps = REPEATS[:]
    rng.shuffle(emails)
    rng.shuffle(discs)
    rng.shuffle(reps)
    conv = [(s, t) for s in CONV_SETTINGS for t in CONV_TWISTS]
    ann = [(s, t) for s in ANN_SETTINGS for t in ANN_TWISTS]
    rng.shuffle(conv)
    rng.shuffle(ann)
    daily = DAILY_SUBJECTS * 6
    rng.shuffle(daily)
    for name, lst, n in (("emails", emails, 49), ("discussions", discs, 49), ("interviews", ivs, 49), ("repeats", reps, 49),
                         ("conversation seeds", conv, 49 * 7), ("announcement seeds", ann, 49 * 5), ("daily seeds", daily, 49 * 4)):
        if len(lst) < n:
            raise SystemExit(f"need {n} {name}, have {len(lst)}")

    plan = {}
    for i, n in enumerate(range(2, 51)):
        tier = "intermediate" if n <= 10 else "upper_intermediate" if n <= 25 else "advanced" if n <= 40 else "very_advanced"
        t = topics[i * 11:(i + 1) * 11]
        d = []
        pool = daily[i * 4:(i + 1) * 4]
        for fmt, subj in pool:
            d.append({"format": fmt, "subject": subj})
        course, question = discs[i]
        brief = {
            "number": n, "tier": tier,
            "reading": {
                "router": {"ctw": [t[0], t[1]], "daily": [d[0], d[1]], "academic": [t[2], t[3]]},
                "lower": {"ctw": [t[4]], "daily": [d[2], d[3]]},
                "upper": {"ctw": [t[5]], "academic": [t[6]]},
            },
            "listening": {
                "router": {"conversations": [{"speakers": s, "situation": w} for s, w in conv[i * 7:i * 7 + 3]],
                           "announcements": [{"setting": s, "content": w} for s, w in ann[i * 5:i * 5 + 3]],
                           "talks": [t[7], t[8]]},
                "lower": {"conversations": [{"speakers": s, "situation": w} for s, w in conv[i * 7 + 3:i * 7 + 5]],
                          "announcements": [{"setting": s, "content": w} for s, w in ann[i * 5 + 3:i * 5 + 5]]},
                "upper": {"conversations": [{"speakers": s, "situation": w} for s, w in conv[i * 7 + 5:i * 7 + 7]],
                          "talks": [t[9], t[10]]},
            },
            "writing": {"email": emails[i], "discussion": {"course": course, "question": question}},
            "speaking": {"repeat_scenario": reps[i], "interview_topic": ivs[i]},
            "notes": [
                "Academic topics are fixed: write about exactly the assigned topic (you choose the angle).",
                "Daily-life, conversation and announcement entries are seeds: invent the concrete details, names, places and numbers yourself; you may swap a daily format if two in this test would both be 'email'.",
                "Choose-a-Response items, Build-a-Sentence items and vocabulary are entirely yours to invent.",
            ],
        }
        plan[f"test_{n:03d}"] = brief
        d_out = SRC / f"test_{n:03d}"
        d_out.mkdir(parents=True, exist_ok=True)
        (d_out / "brief.json").write_text(json.dumps(brief, ensure_ascii=False, indent=1), encoding="utf-8")
    (SRC / "master_plan.json").write_text(json.dumps(plan, ensure_ascii=False, indent=1), encoding="utf-8")
    used = sum(1 for b in plan.values() for _ in range(11))
    print(f"plan written for {len(plan)} tests; {used} academic topics allocated of {len(topics)} available")


if __name__ == "__main__":
    main()
