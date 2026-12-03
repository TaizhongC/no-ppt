"""Regenerate with python-pptx, Pillow, and FFmpeg installed."""
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Inches, Pt

output = Path(__file__).parent
with TemporaryDirectory() as directory:
    poster = Path(directory) / "quadrants.png"
    video = Path(directory) / "motion.mp4"
    image = Image.new("RGB", (320, 180), "#ff3333")
    draw = ImageDraw.Draw(image)
    draw.rectangle((160, 0, 319, 89), fill="#22cc55")
    draw.rectangle((0, 90, 159, 179), fill="#2266ff")
    draw.rectangle((160, 90, 319, 179), fill="#ffdd22")
    image.save(poster)
    run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=160x90:rate=24",
         "-t", "1", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(video)], check=True)

    for kind, width in [("wide", 40 / 3), ("standard", 10)]:
        deck = Presentation()
        deck.slide_width, deck.slide_height = Inches(width), Inches(7.5)
        slide = deck.slides.add_slide(deck.slide_layouts[6])
        slide.background.fill.solid()
        slide.background.fill.fore_color.rgb = RGBColor.from_string("E0E8F0")

        text = slide.shapes.add_textbox(Inches(.5), Inches(.5), Inches(width - 1), Inches(1.5))
        text.name = "Editable mixed text"
        text.text_frame.word_wrap = True
        text.text_frame.margin_left = Inches(.2)
        text.text_frame.vertical_anchor = MSO_ANCHOR.MIDDLE
        paragraph = text.text_frame.paragraphs[0]
        paragraph.alignment = PP_ALIGN.CENTER
        for value, font, size, bold, italic, color in [
            ("Hello & ", "Arial", 22, True, False, "123456"),
            ("世界", "Noto Sans CJK SC", 27, False, True, "904020"),
        ]:
            text_run = paragraph.add_run()
            text_run.text = value
            text_run.font.name = font
            text_run.font.size = Pt(size)
            text_run.font.bold = bold
            text_run.font.italic = italic
            text_run.font.color.rgb = RGBColor.from_string(color)
        paragraph.add_line_break()
        paragraph.add_run().text = "Second line"

        image_shape = slide.shapes.add_picture(str(poster), Inches(1), Inches(2.75), Inches(3), Inches(2.25))
        image_shape.name = "Asymmetric crop"
        image_shape.crop_left, image_shape.crop_top = .09, .15
        image_shape.crop_right, image_shape.crop_bottom = .25, .03
        image_shape.rotation = 13
        image_shape._element.spPr.xfrm.set("flipH", "1")

        movie = slide.shapes.add_movie(str(video), Inches(5), Inches(2.5), Inches(4), Inches(2.25),
                                       poster_frame_image=str(poster), mime_type="video/mp4")
        movie.name = "Playable MP4"

        group = slide.shapes.add_group_shape()
        group.shapes.add_picture(str(poster), Inches(1), Inches(5.5), Inches(1), Inches(1))
        group.shapes.add_picture(str(poster), Inches(2), Inches(5.5), Inches(1), Inches(1))
        group.rotation = 90

        title_slide = deck.slides.add_slide(deck.slide_layouts[5])
        title_slide.shapes.title.text = "Inherited title"
        deck.save(output / f"fidelity-{kind}.pptx")
