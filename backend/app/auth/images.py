import warnings
from io import BytesIO

from fastapi import HTTPException
from PIL import Image, ImageOps, UnidentifiedImageError

MAX_PROFILE_PIXELS = 50_000_000


def normalize_profile_photo(data: bytes) -> bytes:
    """Decode supported images and store a metadata-free WebP."""
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(data), formats=("JPEG", "PNG", "WEBP")) as source:
                if source.width * source.height > MAX_PROFILE_PIXELS:
                    raise HTTPException(status_code=413, detail={"code": "profile_photo_too_large"})
                if getattr(source, "n_frames", 1) != 1:
                    raise HTTPException(status_code=415, detail={"code": "invalid_webp_image"})
                image = ImageOps.exif_transpose(source)
                if image.mode in ("RGBA", "LA") or "transparency" in image.info:
                    rgba = image.convert("RGBA")
                    rgb = Image.new("RGB", rgba.size, "white")
                    rgb.paste(rgba, mask=rgba.getchannel("A"))
                else:
                    rgb = image.convert("RGB")
                cropped = ImageOps.fit(rgb, (960, 1200), method=Image.Resampling.LANCZOS)
                output = BytesIO()
                cropped.save(output, format="WEBP", quality=84, method=4)
                return output.getvalue()
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise HTTPException(
            status_code=413, detail={"code": "profile_photo_too_large"}
        ) from exc
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError) as exc:
        raise HTTPException(status_code=415, detail={"code": "invalid_profile_image"}) from exc
