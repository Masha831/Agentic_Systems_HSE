"""TCP relay for local viewing only. Fixed destinations; no access to Docker or host files."""

import asyncio


async def copy(reader, writer):
    while block := await reader.read(65536):
        writer.write(block)
        await writer.drain()


async def forward(reader, writer, target):
    tasks = set()
    out = None
    try:
        other, out = await asyncio.wait_for(asyncio.open_connection(*target), 4)
        tasks = {
            asyncio.create_task(copy(reader, out)),
            asyncio.create_task(copy(other, writer)),
        }
        await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
    except (OSError, TimeoutError):
        pass
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        writer.close()
        if out:
            out.close()


async def main():
    servers = []
    for local, addr in [
        (18440, ("grafana", 3000)),
        (18441, ("app", 8000)),
        (18442, ("candidate", 8000)),
    ]:
        servers.append(
            await asyncio.start_server(
                lambda r, w, a=addr: forward(r, w, a), "0.0.0.0", local
            )
        )
    await asyncio.gather(*(server.serve_forever() for server in servers))


asyncio.run(main())
