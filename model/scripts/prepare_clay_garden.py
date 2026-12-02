"""Prepare the versioned game plates and sprites from the original ImageGen PNGs."""

import hashlib
import json
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps


ART = Path(__file__).resolve().parents[1] / "assets" / "illustrated" / "clay_garden"
SIZE = (1600, 900)
CARROT_SIZE = (1920, 1080)
RESAMPLE = Image.Resampling.LANCZOS
files = {}


def original(name):
    with Image.open(ART / "source" / f"{name}.png") as image:
        return image.copy()


def write(name, image, *, alpha=False, photo=False):
    destination = ART / "runtime" / f"{name}.webp"
    destination.parent.mkdir(parents=True, exist_ok=True)
    if alpha and not photo:
        image.save(destination, lossless=True, method=6)
    else:
        (image if alpha else image.convert("RGB")).save(destination, quality=90, method=6)
    files[f"{name}.webp"] = {
        "size": list(image.size),
        "alpha": alpha,
        "sha256": hashlib.sha256(destination.read_bytes()).hexdigest(),
    }


def trim(image):
    image = image.convert("RGBA")
    # Remove the model's faint edge speckles while retaining its antialiased contour.
    alpha = image.getchannel("A").point([max(0, round((v - 16) * 255 / 239)) for v in range(256)])
    image.putalpha(alpha)
    return image.crop(alpha.getbbox())


def quadrants(image):
    w, h = image.size
    return [
        trim(image.crop(box))
        for box in [(0, 0, w // 2, h // 2), (w // 2, 0, w, h // 2),
                    (0, h // 2, w // 2, h), (w // 2, h // 2, w, h)]
    ]


def stamp(canvas, image, box):
    left, top, right, bottom = box
    canvas.alpha_composite(image.resize((right - left, bottom - top), RESAMPLE), (left, top))


def sprite(size, image, box):
    canvas = Image.new("RGBA", size)
    stamp(canvas, image, box)
    return canvas


def foreground(size, layouts, plants):
    canvas = Image.new("RGBA", size)
    for index, x, bottom, width in layouts:
        plant = plants[index]
        height = round(width * plant.height / plant.width)
        stamp(canvas, plant, (x, bottom - height, x + width, bottom))
    return canvas


def shade(plate, ellipses):
    alpha = Image.new("L", plate.size)
    draw = ImageDraw.Draw(alpha)
    for x, y, w, h, opacity in ellipses:
        draw.ellipse((x - w, y - h, x + w, y + h), fill=opacity)
    shade_layer = Image.new("RGBA", plate.size, (66, 57, 31))
    shade_layer.putalpha(alpha.filter(ImageFilter.GaussianBlur(9)))
    return Image.alpha_composite(plate.convert("RGBA"), shade_layer)


def carrot_basket_front(basket):
    # Follow the upper edge of the near wicker rim in the 512px basket plate.
    rim = [(0, 209), (106, 211), (120, 217), (136, 229), (176, 238), (205, 245),
           (256, 247), (305, 245), (350, 236), (370, 229), (390, 214), (512, 210)]
    mask = Image.new("L", basket.size)
    ImageDraw.Draw(mask).polygon([*rim, (512, 512), (0, 512)], fill=255)
    front = basket.copy()
    front.putalpha(ImageChops.multiply(basket.getchannel("A"), mask.filter(ImageFilter.GaussianBlur(.65))))
    return front


def carrot(soil, basket, platform, plants):
    plate = ImageOps.fit(original("carrot-background"), CARROT_SIZE, RESAMPLE)
    w, h = CARROT_SIZE
    seam_begin, seam_end = 397, 475
    far = Image.new("RGB", CARROT_SIZE, "#a2af67")
    far.paste(plate.crop((0, 0, w, seam_end)), (0, 0))
    mid = plate.convert("RGBA")
    gradient = Image.new("L", (1, h))
    gradient.putdata([round(255 * max(0, min(1, (y - seam_begin) / (seam_end - seam_begin))))
                      for y in range(h)])
    mid.putalpha(gradient.resize(CARROT_SIZE, Image.Resampling.NEAREST))
    write("carrot/background_far", far)
    write("carrot/background_mid", mid, alpha=True, photo=True)
    write("carrot/platform", sprite(CARROT_SIZE, platform, (746, 774, 1401, 926)), alpha=True)
    write("carrot/foreground", foreground(CARROT_SIZE, [(0, -26, 1109, 372), (2, 1614, 1094, 328),
                                                        (3, 409, 1052, 145)], plants), alpha=True)
    write("carrot/soil_patch", sprite((512, 512), soil, (84, 208, 420, 307)), alpha=True)
    basket_plate = sprite((512, 512), basket, (82, 61, 430, 385))
    write("carrot/basket", basket_plate, alpha=True)
    write("carrot/basket-front", carrot_basket_front(basket_plate), alpha=True)


def tree_stamp(source, size, box, root_shift=0):
    left, top, right, bottom = box
    tree = trim(source)
    if root_shift:
        # Translate the trunk gradually below the upper canopy to meet the existing ground point.
        tree = tree.resize((right - left, bottom - top), RESAMPLE)
        w, h = size
        padded = Image.new("RGBA", size)
        padded.alpha_composite(tree, (left, top))
        mid = top + round(tree.height * .43)
        base = top + round(tree.height * .82)
        return padded.transform(size, Image.Transform.MESH, [
            ((0, 0, w, mid), (0, 0, 0, mid, w, mid, w, 0)),
            ((0, mid, w, base), (0, mid, -root_shift, base, w - root_shift, base, w, mid)),
            ((0, base, w, h), (-root_shift, base, -root_shift, h, w - root_shift, h, w - root_shift, base)),
        ], Image.Resampling.BICUBIC)
    return sprite(size, tree, box)


def berry(basket, raspberry, plants):
    plate = ImageOps.fit(original("berry-background"), SIZE, RESAMPLE)
    plate = shade(plate, [(442, 731, 59, 13, 105), (1162, 731, 55, 13, 105),
                         (803, 822, 70, 13, 90)])
    write("berry/berry_background", plate)
    write("berry/berry_foreground", foreground(SIZE, [(2, -56, 885, 268), (1, 1370, 899, 283),
                                                      (3, 1183, 876, 143)], plants), alpha=True)
    write("berry/berry_tree_left", tree_stamp(original("berry-left-final"), (800, 1120),
                                              (18, 28, 780, 1107), 8), alpha=True, photo=True)
    write("berry/berry_tree_right", tree_stamp(original("berry-right-final"), (800, 1120),
                                               (24, 46, 784, 1107), 7), alpha=True, photo=True)
    write("berry/berry", sprite((256, 256), raspberry, (38, 12, 221, 242)), alpha=True)
    write("berry/berry_basket", sprite((800, 640), basket, (100, 117, 700, 511)), alpha=True)


def apple(basket, plants):
    plate = ImageOps.fit(original("apple-background"), SIZE, RESAMPLE)
    write("apple/background", plate)
    write("apple/foreground", foreground(SIZE, [(1, -22, 910, 286), (3, 237, 908, 146),
                                                (0, 1394, 904, 246)], plants), alpha=True)
    write("apple/tree", tree_stamp(original("apple-tree"), (1040, 1150),
                                   (32, 24, 1000, 1135), -75), alpha=True, photo=True)
    basket_plate = sprite((384, 320), basket, (20, 40, 364, 304))
    write("apple/basket", basket_plate, alpha=True)
    front = basket_plate.copy()
    mask = Image.new("L", front.size)
    draw = ImageDraw.Draw(mask)
    for x in range(mask.width):
        top = round(190 - 38 * ((x - 192) / 175) ** 2)
        draw.line((x, top, x, 319), fill=255)
    front.putalpha(ImageChops.multiply(front.getchannel("A"), mask.filter(ImageFilter.GaussianBlur(.65))))
    write("apple/basket-front", front, alpha=True)


def menu():
    write("menu/background", ImageOps.fit(original("menu-background"), CARROT_SIZE, RESAMPLE))
    for source, asset, vertical_center in [
        ("carrot", "carrot", .26),
        ("berry", "berry", .5),
        ("apple", "apple", .42),
        ("home", "home-game", .13),
    ]:
        cover = ImageOps.fit(original(f"menu-{source}"), (680, 594), RESAMPLE, centering=(.5, vertical_center))
        write(f"menu/{asset}", cover)


def cover_rabbit(art):
    rabbit = original("cover-rabbit").convert("RGBA")
    alpha = rabbit.getchannel("A").point([max(0, min(255, round((v - 16) * 255 / 238))) for v in range(256)])
    left, top, right, bottom = alpha.getbbox()
    scale = 654 / (bottom - top)
    frame = [850, 133, round((right - left) * scale), 654]
    pieces = []
    body = alpha
    # Follow the ear color boundaries and the visible air gap above the waving paw.
    joints = [
        ("rabbit-ear-left", [(0, 0), (511, 0), (511, 401), (485, 402), (462, 405),
                             (440, 410), (418, 417), (395, 425), (370, 437), (352, 447),
                             (0, 447)], (419, 426), 17),
        ("rabbit-ear-right", [(525, 0), (1024, 0), (1024, 452), (679, 452), (658, 437),
                              (636, 425), (609, 417), (579, 409), (551, 405), (525, 402)],
         (618, 426), 17),
        ("rabbit-arm", [(0, 720), (214, 720), (221, 750), (242, 775), (258, 795), (279, 815),
                        (305, 835), (319, 845), (335, 855), (354, 865), (365, 876),
                        (366, 886), (352, 901), (338, 919), (323, 942), (312, 956), (0, 962)],
         (350, 900), None),
    ]
    for name, points, pivot, overlap in joints:
        mask = Image.new("L", rabbit.size)
        ImageDraw.Draw(mask).polygon(points, fill=255)
        body = ImageChops.multiply(body, ImageChops.invert(mask))
        # Underlap the moving part behind the face or torso at its hinge.
        if overlap is None:
            underlap = mask.copy()
            ImageDraw.Draw(underlap).ellipse((310, 877, 401, 950), fill=255)
        else:
            underlap = mask.filter(ImageFilter.MaxFilter(overlap))
        pieces.append((name, ImageChops.multiply(alpha, underlap), pivot))
    pieces.append(("rabbit-body", body, None))

    placements = []
    for name, mask, pivot in pieces:
        cut = mask.getbbox()
        x1, y1, x2, y2 = cut
        part = rabbit.copy()
        part.putalpha(mask)
        art[name] = part.crop(cut)
        box = [round((x1 - left) * scale), round((y1 - top) * scale),
               round((x2 - left) * scale) - round((x1 - left) * scale),
               round((y2 - top) * scale) - round((y1 - top) * scale)]
        piece = {"image": name, "box": box}
        if pivot:
            piece["pivot"] = [round(100 * (pivot[0] - x1) / (x2 - x1)),
                              round(100 * (pivot[1] - y1) / (y2 - y1))]
        placements.append(piece)
    return {"box": frame, "sprites": placements}


def cover():
    background = ImageOps.fit(original("cover-background"), SIZE, RESAMPLE)
    write("cover/background", background)
    apple_branch, berry_branch, apple_fruit, raspberry = quadrants(original("cover-trees"))
    foreground_left, foreground_right, flower_cream, flower_peach = quadrants(original("cover-foreground"))
    cloud, butterfly, leaf_gold, leaf_green = quadrants(original("cover-atmosphere"))
    midpoint = butterfly.width // 2
    body_half = round(butterfly.width * .15)
    art = {
        "branch-left": trim(berry_branch.rotate(17, Image.Resampling.BICUBIC, expand=True)),
        "branch-right": trim(apple_branch.rotate(-17, Image.Resampling.BICUBIC, expand=True)),
        "apple": apple_fruit, "raspberry": raspberry, "cloud": cloud,
        "foreground-left": foreground_left, "foreground-right": foreground_right,
        "flower-cream": flower_cream, "flower-peach": flower_peach,
        "leaf-gold": leaf_gold, "leaf-green": leaf_green,
        "wing-left": butterfly.crop((0, 0, midpoint, butterfly.height)),
        "wing-right": butterfly.crop((midpoint, 0, butterfly.width, butterfly.height)),
        "butterfly-body": butterfly.crop((midpoint - body_half, 0, midpoint + body_half, butterfly.height)),
        "rabbit-shadow": shade(Image.new("RGBA", (306, 70)), [(147, 35, 130, 15, 85), (105, 31, 90, 10, 145)]),
    }

    def place(image, x, y, width, pivot=None):
        height = round(width * art[image].height / art[image].width)
        placement = {"image": image, "box": [x, y, width, height]}
        if pivot:
            placement["pivot"] = pivot
        return placement

    layout = {
        "clouds": [place("cloud", 353, 106, 147), place("cloud", 1051, 31, 165), place("cloud", 1435, 233, 102)],
        "branches": [
            {"box": [-52, -33, 488, 273], "sprites": [
                place("branch-left", 0, 0, 488),
                place("raspberry", 118, 207, 61, [51, 4]),
                place("raspberry", 230, 149, 57, [51, 4]),
                place("raspberry", 339, 83, 51, [51, 4]),
            ]},
            {"box": [1215, -35, 463, 285], "sprites": [
                place("branch-right", 0, 0, 463),
                place("apple", 112, 104, 91, [61, 5]),
                place("apple", 250, 176, 97, [61, 5]),
            ]},
        ],
        "shadow": place("rabbit-shadow", 912, 756, 309),
        "rabbit": cover_rabbit(art),
        "foreground": [place("foreground-left", 479, 769, 308), place("foreground-right", 1382, 764, 306)],
        "flowers": [place("flower-cream", 630, 754, 64), place("flower-peach", 1521, 744, 68)],
        "leaves": [place("leaf-gold", 1206, 269, 29), place("leaf-green", 1357, 236, 34)],
        "butterfly": {"box": [1240, 171, 66, 44], "sprites": [
            {"image": "wing-left", "box": [0, 0, 33, 44], "pivot": [100, 52]},
            {"image": "wing-right", "box": [33, 0, 33, 44], "pivot": [0, 52]},
            {"image": "butterfly-body", "box": [23, 0, 20, 44]},
        ]},
    }
    still = background.convert("RGBA")

    def compose(piece, offset_x=0, offset_y=0):
        x, y, w, h = piece["box"]
        x, y = x + offset_x, y + offset_y
        stamp(still, art[piece["image"]], (x, y, x + w, y + h))

    def compose_layer(layer):
        for piece in layer["sprites"]:
            compose(piece, *layer["box"][:2])

    for piece in layout["clouds"]:
        compose(piece)
    for branch in layout["branches"]:
        compose_layer(branch)
    compose(layout["shadow"])
    compose_layer(layout["rabbit"])
    for piece in [*layout["foreground"], *layout["flowers"], *layout["leaves"]]:
        compose(piece)
    compose_layer(layout["butterfly"])
    write("cover/still", still)
    for name, image in art.items():
        if name.startswith("rabbit"):
            image.thumbnail((768, 1056), RESAMPLE)
        else:
            image.thumbnail((760, 520), RESAMPLE)
        write(f"cover/{name}", image, alpha=True, photo=name != "rabbit-shadow")
    (ART / "runtime" / "cover" / "layout.json").write_text(json.dumps(layout, indent=2) + "\n")


def main():
    soil, basket, raspberry, platform = quadrants(original("clay-props"))
    plants = quadrants(original("clay-foreground"))
    carrot(soil, basket, platform, plants)
    berry(basket, raspberry, plants)
    apple(basket, plants)
    menu()
    cover()
    manifest = {"schemaVersion": 1, "styleReference": "Rabbit Goes Home", "files": files}
    (ART / "runtime" / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    main()
