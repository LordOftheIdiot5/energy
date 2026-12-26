"""Power plants that we show, but could not confirm, by name (looked up one by one on 24 December 2026). The card on the Simulated map says so.

Global Energy Monitor calls them operating without a start year. "Not confirmed" is a reason to say it, not to leave the plant out: only what is
proved not to exist is left out. A size is replaced only when the owner gives another one, and then the card names both.
"""

DOUBT = {
    "Klukowo/Samborsko wind farm": "We could not confirm that this wind farm is built. The owner's own lists of its wind farms do not have it.",
    "Uckermark wind farm": "We could not confirm this wind farm. There is much wind power around this point, but we found no official page with this name and size.",
    "Anjalankoski Mill power station": "We could not confirm the size. The owner reports that the mill's power plant ran in 2024.",
}
OWNER = {
    "Stallbacka power station": (140, "the owner's figure, for two gas turbines of 70 MW", "Svenska kraftnät: https://energiforskmedia.blob.core.windows.net/media/23096/siddy-persson_svk_faskompensering.pdf"),
}

# the source puts these far from where they stand: the place is OpenStreetMap's (looked up on 26 December 2026). name: (longitude, latitude, place code, the words)
OSM = "OpenStreetMap contributors (ODbL): https://www.openstreetmap.org/copyright"
PLACE = {
    "Patnow power station": (18.2392, 52.3033, 0, "The place is OpenStreetMap's. Global Energy Monitor puts this plant about 110 km away."),
    "Nordsee One wind farm": (6.8247, 53.9787, 2, "The place is OpenStreetMap's. Global Energy Monitor puts this wind farm where another one, Nordsee Ost, stands."),
}


def said(plants: list[list]) -> list[list]:
    """Rows of [lon, lat, type, MW, name, ...]: puts in the owner's size and gives what must be said: [name, 'size' or 'doubt', the words, the source]."""
    notes = []
    for p in plants:
        name, ours = p[4], p[3]
        if name in PLACE:
            p[0], p[1], p[5] = PLACE[name][:3]
            notes.append([name, "note", PLACE[name][3], OSM])
        if name in DOUBT:
            notes.append([name, "doubt", DOUBT[name], ""])
        elif name in OWNER and ours != OWNER[name][0]:
            p[3] = float(OWNER[name][0])
            notes.append([name, "size", f"{p[3]:g} MW is {OWNER[name][1]}. Global Energy Monitor has {ours:g} MW.", OWNER[name][2]])
    return sorted(notes)
