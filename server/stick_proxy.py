"""Маршрут /api/stick/* игры Stick With It: прозрачно передаёт запросы локальному серверу дуэлей.

Только стандартная библиотека и FastAPI. Если сервер игры выключен, отвечает 502
и никак не влияет на остальной сайт. Исходники: github.com/n1ghtmare-dev/stick-with-it.
"""
import asyncio

from fastapi import APIRouter, Request, Response
from fastapi.responses import StreamingResponse

HOST, PORT, MAX_BODY = "127.0.0.1", 8017, 640 * 1024
router = APIRouter()


@router.api_route("/api/stick/{path:path}", methods=["GET", "POST"], include_in_schema=False)
async def stick(path: str, request: Request):
    body = await request.body()
    if len(body) > MAX_BODY:
        return Response(status_code=413)
    target = request.url.path + ("?" + request.url.query if request.url.query else "")
    auth = request.headers.get("authorization", "")
    if any(c in target + auth for c in "\r\n") or " " in target:
        return Response(status_code=400)
    try:
        reader, writer = await asyncio.wait_for(asyncio.open_connection(HOST, PORT), 3)
        head = f"{request.method} {target} HTTP/1.0\r\nHost: stick\r\nContent-Length: {len(body)}\r\n"
        if auth:
            head += f"Authorization: {auth}\r\n"
        writer.write(head.encode("latin-1") + b"\r\n" + body)
        await writer.drain()
        raw = (await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), 15)).decode("latin-1").split("\r\n")
        status = int(raw[0].split(" ", 2)[1])
    except Exception:
        return Response(status_code=502, headers={"Cache-Control": "no-store"})
    headers = {k.lower(): v.strip() for k, _, v in (line.partition(":") for line in raw[1:] if line)}
    kind = headers.get("content-type", "application/json")

    async def pipe():
        try:
            while chunk := await reader.read(16384):
                yield chunk
        finally:
            writer.close()

    keep = {"Cache-Control": "no-store", "X-Accel-Buffering": "no"}
    if kind.startswith("text/event-stream"):
        return StreamingResponse(pipe(), status_code=status, media_type=kind, headers=keep)
    data = b"".join([c async for c in pipe()])
    return Response(data, status_code=status, media_type=kind, headers=keep)
