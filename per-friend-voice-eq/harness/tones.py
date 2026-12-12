import math, struct, subprocess, sys
tones = [100, 400, 1500, 4000, 10000]
def level(path):
    raw = subprocess.run(["ffmpeg","-v","error","-i",path,"-ac","1","-ar","48000","-f","f32le","-"],capture_output=True,check=True).stdout
    x = struct.unpack(f"<{len(raw)//4}f", raw)
    x = x[len(x)//4: len(x)//4 + 48000]  # 1 s from the middle, skip encoder start-up
    n = len(x); out = []
    for f in tones:
        w = 2*math.pi*f/48000; c = 2*math.cos(w); s1 = s2 = 0.0
        for i, v in enumerate(x):
            h = 0.5 - 0.5*math.cos(2*math.pi*i/(n-1))
            s0 = v*h + c*s1 - s2; s2, s1 = s1, s0
        p = s1*s1 + s2*s2 - c*s1*s2
        out.append(20*math.log10(2*math.sqrt(p)/(n*0.5)+1e-12))
    return out
rows = {p.rsplit("/",1)[1]: level(p) for p in sys.argv[1:]}
flat = rows["1-flat-friend-a.webm"]
print("clip".ljust(24), "".join(f"{t:>9}" for t in tones))
for name, vals in rows.items():
    print(name.ljust(24), "".join(f"{v:9.1f}" for v in vals))
print()
for name, vals in rows.items():
    base = rows[name.replace("2-changed","1-flat").replace("3-reset","1-flat")]
    print(("Δ vs flat " + name).ljust(36), "".join(f"{v-b:+7.1f}" for v, b in zip(vals, base)))
