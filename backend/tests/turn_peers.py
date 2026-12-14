"""Asks a TURN server what it allows.

python turn_peers.py PORT USER PASSWORD ADDRESS...     which addresses it will pass traffic to
python turn_peers.py PORT USER PASSWORD --many=NUMBER  how many connections it gives one user at once
"""

import asyncio
import sys

from aioice import stun, turn


async def connect(port, username, password):
    _, inner = await asyncio.get_running_loop().create_datagram_endpoint(
        lambda: turn.TurnClientUdpProtocol(("127.0.0.1", port), username=username, password=password, lifetime=60, channel_refresh_time=60),
        remote_addr=("127.0.0.1", port),
    )
    await inner.connect()
    return inner


async def main(port, username, password, addresses):
    if addresses[0].startswith("--many="):
        held = []
        try:
            for _ in range(int(addresses[0].split("=")[1])):
                held.append(await connect(port, username, password))
        except stun.TransactionFailed:
            pass
        print(len(held))
        for inner in held:
            await inner.delete()
        return
    inner = await connect(port, username, password)
    for number, address in enumerate(addresses):
        try:
            await inner.channel_bind(0x4000 + number, (address, 9999))
            print("allowed")
        except stun.TransactionFailed:
            print("refused")
    await inner.delete()


asyncio.run(main(int(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4:]))
