"""A scripted browser: makes a real WebRTC call through the app, then leaves in the chosen way.

  close   the page closes the connection normally
  vanish  the browser is killed without saying anything
  end     the End call button
  silent  asks for a call but never connects any audio

With "speak": a 48 kHz mono WAV file, the caller waits for the opening to end, says it, and times the reply.
"""
import asyncio
import fractions
import json
import os
import sys
import time
import urllib.error
import urllib.request
import wave

from aiortc import RTCConfiguration, RTCIceServer, RTCPeerConnection, RTCSessionDescription
from aiortc.mediastreams import AudioStreamTrack
from av import AudioFrame


class Speaker(AudioStreamTrack):
    """Silence, until told to say something."""

    def __init__(self):
        super().__init__()
        self.sound, self.sent, self.started, self.finished = b"", 0, None, None

    def say(self, path):
        with wave.open(path) as file:
            self.sound = file.readframes(file.getnframes())

    async def recv(self):
        self.started = self.started or time.monotonic()
        await asyncio.sleep(max(0, self.started + self.sent / 48000 - time.monotonic()))
        chunk, self.sound = self.sound[:1920], self.sound[1920:]
        if chunk and not self.sound:
            self.finished = time.monotonic()
        frame = AudioFrame(format="s16", layout="mono", samples=960)
        frame.planes[0].update(chunk.ljust(frame.planes[0].buffer_size, b"\0")[: frame.planes[0].buffer_size])
        frame.sample_rate, frame.pts, frame.time_base = 48000, self.sent, fractions.Fraction(1, 48000)
        self.sent += 960
        return frame


def loud(frame):
    samples = memoryview(bytes(frame.planes[0])).cast("h")
    return max(samples, default=0) > 500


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
    mic = Speaker()
    pc.addTrack(mic)

    frames = 0
    sounds = []  # when the other end was not silent

    @pc.on("track")
    def heard(track):
        async def drain():
            nonlocal frames
            while True:
                try:
                    frame = await track.recv()
                    frames += 1
                    if args.get("speak") and loud(frame):
                        sounds.append(time.monotonic())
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
    if args.get("speak"):
        begun = time.monotonic()
        # The opening cannot be interrupted, so wait until it has been quiet for a moment.
        while time.monotonic() - begun < 30 and not (sounds and time.monotonic() - sounds[-1] > 1.5):
            await asyncio.sleep(0.1)
        print(json.dumps({"openingHeard": bool(sounds)}), flush=True)
        mic.say(args["speak"])
        while mic.finished is None:
            await asyncio.sleep(0.05)
        reply = None
        while time.monotonic() - mic.finished < 20 and reply is None:
            reply = next((t - mic.finished for t in sounds if t > mic.finished), None)
            await asyncio.sleep(0.05)
        print(json.dumps({"replySeconds": reply and round(reply, 2)}), flush=True)
    await asyncio.sleep(args["hold"])
    print(json.dumps({"framesHeard": frames}), flush=True)
    if args["mode"] == "vanish":
        os._exit(0)
    if args["mode"] == "end":
        await asyncio.to_thread(post, args["base"], args["cookie"], {"action": "end", "callId": answer["callId"]})
    await pc.close()


asyncio.run(main())
