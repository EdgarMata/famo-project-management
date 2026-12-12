"""Install the browser assets for the functional image from pinned release archives."""

import base64
import hashlib
import io
import sys
import tarfile
from pathlib import Path
from urllib.request import Request, urlopen


NPM = "https://registry.npmjs.org/"
ARCHIVES = (
    (
        "https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz",
        "a0b0eade3c3b01c2ea2961f60210a9553665f267fa5f661178ff8d7a1d12254cd"
        "5fc1759623b61f78b46e6da22301d4f3eb62dc4e09f6a850292fb6e1fedc024",
        {"dist/xlsx.full.min.js": "xlsx.js", "LICENSE": "licenses/SheetJS.txt"},
    ),
    (
        NPM + "pdfjs-dist/-/pdfjs-dist-6.5.438.tgz",
        "vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA==",
        {
            "legacy/build/pdf.min.mjs": "pdf.min.mjs",
            "legacy/build/pdf.worker.min.mjs": "pdf.worker.min.mjs",
            "LICENSE": "licenses/PDF.js.txt",
        },
    ),
    (
        NPM + "jspdf/-/jspdf-4.2.1.tgz",
        "YyAXyvnmjTbR4bHQRLzex3CuINCDlQnBqoSYyjJwTP2x9jDLuKDzy7aKUl0hgx3uhcl7xzg32agn5vlie6HIlQ==",
        {"dist/jspdf.umd.min.js": "jspdf.js", "LICENSE": "licenses/jsPDF.txt"},
    ),
    (
        NPM + "jspdf-autotable/-/jspdf-autotable-5.0.9.tgz",
        "wIOG2ggjG6Y7qvqjgFACZZeu+oHxoxrhwCn1lTMxjPhojLVVvu2U2yS2srVCYl0CXe6pqiG/jQMIIS0CFn1ssw==",
        {
            "dist/jspdf.plugin.autotable.min.js": "jspdf-autotable.js",
            "LICENSE.txt": "licenses/AutoTable.txt",
        },
    ),
    (
        NPM + "pdf-lib/-/pdf-lib-1.17.1.tgz",
        "V/mpyJAoTsN4cnP31vc0wfNA1+p20evqqnap0KLoRUN0Yk/p3wN52DOEsL4oBFcLdb76hlpKPtzJIgo67j/XLw==",
        {"dist/pdf-lib.min.js": "pdf-lib.js", "LICENSE.md": "licenses/pdf-lib.txt"},
    ),
    (
        NPM + "write-excel-file/-/write-excel-file-4.1.12.tgz",
        "9BaPIOPbQIiPCPoEH/BHMYkNuWDJWIEnDUW+rAJ4ZlgEmz+Z1vgXrggPa4CmLVYvN824YzcBeQKJz6NRt4MtTg==",
        {
            "bundle/write-excel-file.min.js": "write-excel-file.js",
            "LICENSE": "licenses/write-excel-file.txt",
        },
    ),
)
PDF_RESOURCES = ("cmaps/", "standard_fonts/", "wasm/", "iccs/")
MAX_ARCHIVE_BYTES = 32 * 1024 * 1024


def install_assets(destination):
    for url, integrity, files in ARCHIVES:
        request = Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urlopen(request, timeout=30) as response:
            data = response.read(MAX_ARCHIVE_BYTES + 1)
        digest = hashlib.sha512(data).digest()
        if len(data) > MAX_ARCHIVE_BYTES or integrity not in {
            digest.hex(),
            base64.b64encode(digest).decode(),
        }:
            raise RuntimeError(f"Falhou a validação do arquivo {url}")
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
            selected = files.copy()
            if "/pdfjs-dist/" in url:
                for member in archive.getmembers():
                    filename = member.name.removeprefix("package/")
                    parts = filename.split("/")
                    if member.isfile() and len(parts) == 2 and filename.startswith(PDF_RESOURCES):
                        if parts[-1] not in {"", ".", ".."} and "\\" not in filename:
                            selected[filename] = filename
            for source, target in selected.items():
                member = archive.getmember("package/" + source)
                if not member.isfile():
                    raise RuntimeError(f"Entrada inesperada no arquivo: {source}")
                path = destination / target
                path.parent.mkdir(parents=True, exist_ok=True)
                with archive.extractfile(member) as asset:
                    path.write_bytes(asset.read())


if __name__ == "__main__":
    install_assets(Path(sys.argv[1]))
