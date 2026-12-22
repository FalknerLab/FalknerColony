"""Response shapes, one per kind of request, as JSON Schemas for structured outputs. The
browser's app/domain/cards.js reads exactly these fields."""

CARD_FIELDS = [
    "cage_id", "sex_num", "strain", "dob", "wean", "location",
    "protocol", "contact", "genotype", "animals", "tbg",
]

ADD = {
    "type": "object",
    "properties": {
        "cards": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {k: {"type": "string"} for k in CARD_FIELDS},
                "required": CARD_FIELDS,
                "additionalProperties": False,
            },
        },
    },
    "required": ["cards"],
    "additionalProperties": False,
}

REMOVE = {
    "type": "object",
    "properties": {"cage_ids": {"type": "array", "items": {"type": "string"}}},
    "required": ["cage_ids"],
    "additionalProperties": False,
}

SCHEMAS = {"add": ADD, "remove": REMOVE}
