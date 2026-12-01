from PIL import Image, ImageDraw

import sys
SRC = sys.argv[1] if len(sys.argv) > 1 else r"D:\DeepSeek\cxstudy-host-kit\launcher\assets\icon-raw.png"
OUT_PNG = r"D:\DeepSeek\cxstudy-host-kit\launcher\assets\icon.png"
OUT_ICO = r"D:\DeepSeek\cxstudy-host-kit\launcher\assets\app.ico"

im = Image.open(SRC).convert("RGBA")
rgb = im.convert("RGB")
w, h = rgb.size
for xy in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
    ImageDraw.floodfill(rgb, xy, (255, 0, 255), thresh=45)

px = rgb.load()
alpha = Image.new("L", (w, h), 255)
ap = alpha.load()
for y in range(h):
    for x in range(w):
        r, g, b = px[x, y]
        if r > 240 and g < 20 and b > 240:
            ap[x, y] = 0

im.putalpha(alpha)
box = im.getbbox()
if box:
    im = im.crop(box)

# 四周留 8% 透明边距，避免图标贴边
side = max(im.size)
pad = int(side * 0.08) * 2
canvas = Image.new("RGBA", (side + pad, side + pad), (0, 0, 0, 0))
canvas.paste(im, ((canvas.width - im.width) // 2, (canvas.height - im.height) // 2), im)

canvas.resize((512, 512), Image.LANCZOS).save(OUT_PNG)
canvas.save(OUT_ICO, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("png", OUT_PNG, "ico", OUT_ICO)
