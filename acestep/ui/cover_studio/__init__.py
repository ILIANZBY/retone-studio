"""Serve the local cover studio with the existing Gradio generation queue."""

import os
from pathlib import Path

from starlette.responses import FileResponse, JSONResponse
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles


def studio_app_kwargs(blocks, init_params, host, auth, share):
    """Mount the single-purpose UI when launching the local cover demo."""
    if os.getenv("ACESTEP_COVER_DEMO") != "1" or auth or share:
        return {}
    if host not in ("localhost", "127.0.0.1", "::1"):
        return {}

    from acestep.ui.gradio.interfaces.cover_demo import STYLES
    from .arrange import OPTIONS

    dist = Path(__file__).parent / "dist"
    sample = Path(os.getenv("ACESTEP_COVER_SAMPLE") or "")
    cover_index = next(i for i, fn in blocks.fns.items() if fn.api_name == "cover_song")
    arrange_index = next(i for i, fn in blocks.fns.items() if fn.api_name == "arrange_song")

    async def index(request):
        return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})

    async def session(request):
        return JSONResponse({
            "styles": list(STYLES),
            "fn_index": cover_index,
            "arrange_index": arrange_index,
            "options": list(OPTIONS),
            "ready": bool(init_params.get("enable_generate")),
            "sample_available": sample.is_file() and sample.name == "sugar-plum.wav",
        }, headers={"Cache-Control": "no-store"})

    routes = [
        Route("/", index),
        Route("/studio/session", session),
        Mount("/studio-assets", app=StaticFiles(directory=dist / "assets")),
    ]
    if sample.is_file() and sample.name == "sugar-plum.wav":
        async def example(request):
            return FileResponse(sample, media_type="audio/wav")

        routes.append(Route("/studio/example.wav", example))
    return {"routes": routes}
