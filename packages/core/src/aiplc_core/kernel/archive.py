"""Bounded-memory JSON export of explicitly selected columns."""

import json
from zipfile import ZipFile

from sqlalchemy import Select
from sqlalchemy.ext.asyncio import AsyncSession


async def write_rows[*Ts](
    db: AsyncSession, archive: ZipFile, name: str, query: Select[*Ts]
) -> None:
    result = await db.stream(query.execution_options(yield_per=100))
    with archive.open(name + ".json", "w", force_zip64=True) as out:
        out.write(b"[")
        first = True
        async for row in result.mappings():
            if not first:
                out.write(b",")
            out.write(json.dumps(dict(row), default=str, ensure_ascii=False).encode())
            first = False
        out.write(b"]")
