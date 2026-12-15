from io import BytesIO

import pytest
from fastapi import HTTPException
from PIL import Image

from app.auth.images import normalize_profile_photo
from app.events.receipts import MAX_RECEIPT_BYTES, validate_receipt


def image_bytes(format_name: str) -> bytes:
    output = BytesIO()
    Image.new("RGB", (32, 48), "blue").save(output, format=format_name)
    return output.getvalue()


@pytest.mark.parametrize(("format_name", "extension"), [
    ("JPEG", ".jpg"),
    ("PNG", ".png"),
    ("WEBP", ".webp"),
])
def test_receipt_formats_are_accepted_without_conversion(format_name, extension):
    original = image_bytes(format_name)
    assert validate_receipt(original) == extension
    with Image.open(BytesIO(original)) as image:
        assert image.format == format_name


def test_invalid_images_are_rejected():
    for validate in (validate_receipt, normalize_profile_photo):
        with pytest.raises(HTTPException) as error:
            validate(b"not an image")
        assert error.value.status_code == 415


def test_profile_photo_is_normalized_and_receipt_limit_is_eight_mib():
    with Image.open(BytesIO(normalize_profile_photo(image_bytes("PNG")))) as image:
        assert image.format == "WEBP"
        assert image.size == (960, 1200)
    assert MAX_RECEIPT_BYTES == 8 * 1024 * 1024
