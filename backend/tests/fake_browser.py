"""A scripted browser: makes a real WebRTC call through the app, then leaves in the chosen way.

  close   the page closes the connection normally
  vanish  the browser is killed without saying anything
  end     the End call button
  silent  asks for a call but never connects any audio
"""
import asyncio
import json
import os
import sys
import urllib.error
import urllib.request

from aiortc import RTCConfiguration, RTCIceServer, RTCPeerConnection, RTCSessionDescription
from aiortc.mediastreams import AudioStreamTrack


def post(base, cookie, body):
    request = urllib.request.Request(
        f"{base}/api/live-call", data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "Cookie": cookie, "Origin": base},
    )
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        return error.code, json.load(error)


def relay_only(sdp):
    """Leaves only the relay addresses, so every path between the two ends goes through the TURN server."""
    return "".join(line for line in sdp.splitlines(True) if not line.startswith("a=candidate") or " typ relay" in line)


async def main():
    args = json.loads(sys.argv[1])
    relay = args.get("relay")
    servers = []
    if relay:
        _, ice = await asyncio.to_thread(post, args["base"], args["cookie"], {"action": "ice"})
        servers = [RTCIceServer(s["urls"], s.get("username"), s.get("credential")) for s in ice["iceServers"]]
    pc = RTCPeerConnection(RTCConfiguration(iceServers=servers))
    pc.addTrack(AudioStreamTrack())

    frames = 0

    @pc.on("track")
    def heard(track):
        async def drain():
            nonlocal frames
            while True:
                try:
                    await track.recv()
                    frames += 1
                except Exception:
                    return

        asyncio.ensure_future(drain())

    await pc.setLocalDescription(await pc.createOffer())
    status, answer = await asyncio.to_thread(
        post, args["base"], args["cookie"],
        {"action": "offer", "sdp": relay_only(pc.localDescription.sdp) if relay else pc.localDescription.sdp, **args["body"]},
    )
    print(json.dumps({"status": status, **{k: v for k, v in answer.items() if k != "sdp"}}), flush=True)
    if status != 200:
        return await pc.close()
    if args["mode"] == "silent":
        os._exit(0)
    remote = relay_only(answer["sdp"]) if relay else answer["sdp"]
    if relay:
        print(json.dumps({"relayAddresses": remote.count("a=candidate")}), flush=True)
    await pc.setRemoteDescription(RTCSessionDescription(sdp=remote, type=answer["type"]))
    for _ in range(100):
        if pc.connectionState == "connected":
            break
        await asyncio.sleep(0.1)
    print(json.dumps({"connected": pc.connectionState == "connected"}), flush=True)
    await asyncio.sleep(args["hold"])
    print(json.dumps({"framesHeard": frames}), flush=True)
    if args["mode"] == "vanish":
        os._exit(0)
    if args["mode"] == "end":
        await asyncio.to_thread(post, args["base"], args["cookie"], {"action": "end", "callId": answer["callId"]})
    await pc.close()


asyncio.run(main())
