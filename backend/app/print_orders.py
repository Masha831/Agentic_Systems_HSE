"""Local demo reservations, without billing, addresses, or a print provider."""

from datetime import UTC, datetime
from hashlib import sha256
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field

from . import print_book, store

router = APIRouter(prefix='/api/stories/{sid}/print')


class Edition(BaseModel, extra='forbid'):
    cover: Literal['ink', 'wine', 'linen']


class Reservation(Edition):
    copies: int = Field(ge=1, le=20, strict=True)
    revision: str = Field(pattern=r'^[a-f0-9]{64}$')


def _edition(sid, cover, preview=False):
    story = store.get('story', sid)
    if not story:
        raise HTTPException(404, 'История не найдена.')
    saved = store.list_('chapter', sid)
    if not story.get('chapters'):
        raise HTTPException(400, 'Сначала соберите хотя бы одну главу.')
    try:
        chapters = [saved[cid] for cid in story['chapters']]
        pdf, pages = print_book.render(story, chapters, cover, preview)
    except (KeyError, TypeError, OSError):
        raise HTTPException(409, 'Проверьте главы и фотографии перед печатью.') from None
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from None
    return pdf, pages, sha256(pdf).hexdigest(), story, chapters


@router.post('/preview')
def preview(sid: str, body: Edition):
    _, pages, revision, _, _ = _edition(sid, body.cover, True)
    return {'pages': pages, 'revision': revision}


@router.get('/orders')
def history(sid: str):
    return store.print_orders(sid)


@router.post('/orders')
def reserve(sid: str, body: Reservation):
    pdf, _, revision, story, chapters = _edition(sid, body.cover)
    changed = HTTPException(409, 'Книга изменилась. Обновите макет и проверьте страницы ещё раз.')
    if body.revision != revision:
        raise changed
    order = dict(id=uuid4().hex, story=sid, created=datetime.now(UTC).isoformat(), **body.model_dump())
    try:
        result = store.save_print_order(order, pdf, story, chapters)
        if not result:
            raise changed
        return result
    except KeyError:
        raise HTTPException(404, 'История удалена.') from None


@router.get('/orders/{order_id}/pdf')
def download(sid: str, order_id: str):
    data = store.print_file(sid, order_id)
    if not data:
        raise HTTPException(404, 'Заявка не найдена в этой книге.')
    return Response(
        data,
        media_type='application/pdf',
        headers={
            'Content-Disposition': f'attachment; filename="pomnu-{order_id[:8]}.pdf"',
            'X-Content-Type-Options': 'nosniff',
        },
    )
