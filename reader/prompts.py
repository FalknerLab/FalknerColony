"""Card-reading instructions, one per kind of request. Adapted from v1's PROMPT and RM_PROMPT
(js/photos.js). The output format is enforced by the JSON schemas in schemas.py, so these say
what to read, not how to format it."""

ADD = """The photo shows one or more mouse cage cards, often under red light. Read EVERY card \
visible and return one entry per card.

For each card:
- cage_id: the cage ID printed on the card, e.g. C00010456.
- sex_num: sex and number of animals, e.g. "4F" or "2M".
- strain: the strain.
- dob: the date of birth, as written.
- wean: the Wean date on the card, as written.
- location: the location, if one is written on the card.
- protocol: the protocol number.
- contact: the Contact name. If a printed name is crossed out and a name is handwritten \
instead, give the handwritten name.
- genotype: the handwritten genotype line. Copy only the legible text; never add notes such as \
"partly hidden".
- animals: the animal IDs listed at the bottom right of the card (such as L, R, B, L2, R2), each \
followed by its handwritten genotype result, formatted like "L +/-; R -/-; B +/-". List every \
animal ID printed on the card, in order. If an animal's result is blank, write -/- for it; write \
something else only if a different result is actually marked.
- tbg: "Checked" or "Unchecked".

Use "" for anything that isn't legible or isn't on the card. Don't guess hidden text: leave it \
"" instead. If there are no cage cards in the photo, return no entries."""

REMOVE = """The photo shows one or more mouse cage cards. Return the cage ID printed on each \
card (format like C00010456), one entry per card. Include only IDs you can read clearly. If there \
are no cage cards in the photo, return no entries."""

PROMPTS = {"add": ADD, "remove": REMOVE}
