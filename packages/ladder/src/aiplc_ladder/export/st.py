"""The ``.st`` export: a header, one empty line and the stored source, unchanged."""

from __future__ import annotations

import hashlib

from aiplc_ladder.export.header import ExportHeader, block, opening, width_note, wrapped

HASH_NOTE = (
    "The program starts after the empty line below this comment and is exactly the saved text. Its "
    "SHA-256 is {sha256}."
)
ADDRESS_NOTE = (
    "The I/O addresses are for the OpenPLC runtime. In CODESYS %QW0 and %QX0.0 are the same "
    "memory, and so are %IW0 and %IX0.0, so one variable would overwrite another. Change the "
    "addresses before you use this program there."
)


class StExporter:
    """Every program has this export, also one that does not compile."""

    def export(self, source: str, header: ExportHeader) -> bytes:
        stored = source.encode("utf-8")
        note = HASH_NOTE.format(sha256=hashlib.sha256(stored).hexdigest())
        lines = [
            *opening(header),
            "",
            *wrapped(note),
            "",
            *wrapped(ADDRESS_NOTE),
            *width_note(source),
        ]
        return f"{block(lines)}\n\n".encode() + stored
