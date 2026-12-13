"""Asks a TURN server which addresses it will pass traffic to: python turn_peers.py PORT USER PASSWORD ADDRESS..."""

import asyncio
import sys

from aioice import stun, turn


async def main(port, username, password, addresses):
    client, inner = await asyncio.get_running_loop().create_datagram_endpoint(
        lambda: turn.TurnClientUdpProtocol(("127.0.0.1", port), username=username, password=password, lifetime=60, channel_refresh_time=60),
        remote_addr=("127.0.0.1", port),
    )
    await inner.connect()
    for number, address in enumerate(addresses):
        try:
            await inner.channel_bind(0x4000 + number, (address, 9999))
            print("allowed")
        except stun.TransactionFailed:
            print("refused")
    await inner.delete()


asyncio.run(main(int(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4:]))
