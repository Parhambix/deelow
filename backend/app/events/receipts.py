import warnings
from io import BytesIO

from fastapi import HTTPException
from PIL import Image, UnidentifiedImageError

MAX_RECEIPT_BYTES = 8 * 1024 * 1024
RECEIPT_TYPES = {
    "JPEG": (".jpg", "image/jpeg"),
    "PNG": (".png", "image/png"),
    "WEBP": (".webp", "image/webp"),
}


def validate_receipt(data: bytes) -> str:
    """Validate the image without changing the original receipt bytes."""
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(data), formats=tuple(RECEIPT_TYPES)) as image:
                if image.width * image.height > 50_000_000 or getattr(image, "n_frames", 1) != 1:
                    raise HTTPException(status_code=415, detail={"code": "invalid_receipt_image"})
                extension = RECEIPT_TYPES[image.format][0]
                image.verify()
                return extension
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise HTTPException(status_code=415, detail={"code": "invalid_receipt_image"}) from exc
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError, KeyError) as exc:
        raise HTTPException(status_code=415, detail={"code": "invalid_receipt_image"}) from exc
