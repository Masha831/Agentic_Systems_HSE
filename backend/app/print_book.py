"""Typeset saved chapters only. The preview is rasterized from the actual PDF."""

import base64
import re
import threading
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape

import pypdfium2 as pdfium
from PIL import Image, ImageOps
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import Paragraph

from . import config, store

# ReportLab's font subsets and PDFium must not be used concurrently.
_render_lock = threading.Lock()
for face in ('Regular', 'Italic'):
    pdfmetrics.registerFont(TTFont(face, str(Path(__file__).with_name('fonts') / f'PT_Serif-Web-{face}.ttf')))

COVERS = {'ink': '#193e48', 'wine': '#723739', 'linen': '#e2d5be'}
W, H = 180 * mm, 210 * mm
MARGIN = 48
WIDTH = W - 2 * MARGIN


def _photo(src):
    # Never give ReportLab an untrusted path or URL, even from saved chapters.
    if re.fullmatch(r'/media/[a-f0-9]{32}\.(jpg|png|webp)', src):
        path = store.media_dir() / Path(src).name
    elif re.fullmatch(r'assets/img/[a-z0-9-]+\.(jpg|png|webp)', src):
        path = config.FRONTEND_DIR / src
    else:
        raise ValueError('Не удалось найти фотографию в книге.')
    if path.is_symlink() or not path.is_file():
        raise ValueError('Фотография недоступна. Проверьте главу перед печатью.')
    with Image.open(path) as image:
        if image.width * image.height > 40_000_000:
            raise ValueError('Слишком большая фотография.')
        image.draft('RGB', (1800, 1800))
        image.thumbnail((1800, 1800))
        rgb = ImageOps.exif_transpose(image).convert('RGB')
        data = BytesIO()
        rgb.save(data, 'JPEG', quality=91)
        return ImageReader(data), rgb.width, rgb.height


def _paragraph(text, size, color, face='Regular'):
    # Stored prose isn't markup. Resolve only the app's person/place tokens.
    plain = re.sub(r'\[\[(?:p|l):[^|\]]+\|([^\]]+)\]\]', r'\1', text)
    style = ParagraphStyle(
        'book',
        fontName=face,
        fontSize=size,
        leading=size * 1.35,
        textColor=HexColor(color),
        allowOrphans=False,
        allowWidows=False,
    )
    return Paragraph(escape(plain).replace('\n', '<br/>'), style)


def _typeset(story, chapters, cover):
    out = BytesIO()
    c = Canvas(out, pagesize=(W, H), invariant=True, pageCompression=1)
    ink = '#28231f'
    accent = COVERS[cover] if cover != 'linen' else '#69543e'
    c.setTitle(story['title'])
    c.setFillColor(HexColor(COVERS[cover]))
    c.rect(0, 0, W, H, fill=1, stroke=0)
    foil = '#f6e5c6' if cover != 'linen' else ink
    c.setFillColor(HexColor(foil))
    c.setStrokeColor(HexColor(foil))
    c.setLineWidth(0.6)
    c.rect(21, 21, W - 42, H - 42)
    c.setFont('Italic', 17)
    c.drawCentredString(W / 2, H - 86, 'Помню')
    for size in range(32, 15, -2):
        title = _paragraph(story['title'], size, foil)
        title.style.alignment = 1
        _, height = title.wrap(WIDTH, H)
        if height < H * 0.46:
            break
    else:
        raise ValueError('Сократите название истории для обложки.')
    title.drawOn(c, MARGIN, (H - height) / 2 + 12)
    c.line(W / 2 - 22, 119, W / 2 + 22, 119)
    c.setFont('Regular', 13)
    c.drawCentredString(W / 2, 82, 'Семейная книга')
    c.showPage()

    def page():
        if c.getPageNumber() > 60:
            raise ValueError('Макет рассчитан максимум на 60 страниц.')
        c.setFillColor(HexColor(accent))
        c.setFont('Italic', 10)
        c.drawString(MARGIN, H - 35, 'Помню')
        c.drawRightString(W - MARGIN, H - 35, f'Глава {number}')
        c.drawCentredString(W / 2, 26, str(c.getPageNumber() - 1))
        return H - 62

    def text(value, size=14, color=ink, face='Regular'):
        nonlocal y
        para = _paragraph(value, size, color, face)
        while True:
            _, height = para.wrap(WIDTH, H)
            if y - height >= MARGIN:
                para.drawOn(c, MARGIN, y - height)
                y -= height + 12
                return
            parts = para.split(WIDTH, y - MARGIN) if y > MARGIN else []
            if not parts and y == H - 62:
                raise ValueError('Не удалось разбить текст на страницы.')
            if parts:
                head, para = parts
                _, height = head.wrap(WIDTH, H)
                head.drawOn(c, MARGIN, y - height)
            c.showPage()
            y = page()

    for number, chapter in enumerate(chapters, 1):
        y = page()
        text(chapter['title'], 26, accent)
        for block in chapter['blocks']:
            kind = block['t']
            if kind == 'p':
                text(block['text'])
            elif kind == 'quote':
                text('«' + block['text'].rstrip('.') + '»', 17, accent, 'Italic')
            elif kind == 'fig':
                photo, w, h = _photo(block['img']['src'])
                # Keep the photo with its caption, shrinking it to fit a partly filled page.
                available = y - MARGIN - 65
                if available < min(185, WIDTH * h / w):
                    c.showPage()
                    y = page()
                    available = y - MARGIN - 65
                scale = min(WIDTH / w, 290 / h, available / h)
                w, h = w * scale, h * scale
                y -= h
                c.drawImage(photo, (W - w) / 2, y, w, h)
                y -= 7
                for key in ('caption', 'credit'):
                    if block.get(key):
                        text(block[key], 10, '#524f4b', 'Italic')
        c.showPage()
    c.save()
    return out.getvalue()


def render(story, chapters, cover, preview=False):
    if sum(len(ch['blocks']) for ch in chapters) > 300 or len(chapters) > 59:
        raise ValueError('Слишком много материала для одного макета.')
    with _render_lock:
        pdf = _typeset(story, chapters, cover)
        if len(pdf) > 20 * 1024**2:
            raise ValueError('Размер макета превышает 20 МБ.')
        images = []
        if preview:
            with pdfium.PdfDocument(pdf) as doc:
                for page in doc:
                    bitmap = page.render(scale=1.35)
                    data = BytesIO()
                    bitmap.to_pil().convert('RGB').save(data, 'JPEG', quality=88)
                    images.append(base64.b64encode(data.getvalue()).decode('ascii'))
                    bitmap.close()
                    page.close()
        return pdf, images
