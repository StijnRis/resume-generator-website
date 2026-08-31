import {
  CV_DISABLE_LIGATURES_CSS,
  CV_PAGE_HEIGHT_MM,
  CV_PAGE_PADDING_MM,
  CV_PAGE_WIDTH_MM,
} from "@/lib/cv/page-geometry";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function downloadCvPdf(
  element: HTMLElement,
  filename: string,
  pageCount: number,
): Promise<void> {
  const clone = element.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(".cv-page").forEach((page) => {
    if (page instanceof HTMLElement) {
      page.style.boxShadow = "none";
      page.style.marginBottom = "0";
    }
  });

  const styles = `
    @page { size: A4 portrait; margin: 0; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      font-family: Calibri, Carlito, "Liberation Sans", "Segoe UI", sans-serif;
      ${CV_DISABLE_LIGATURES_CSS}
    }
    .cv-document,
    .cv-page,
    .cv-page * {
      ${CV_DISABLE_LIGATURES_CSS}
    }
    .cv-document {
      width: ${CV_PAGE_WIDTH_MM}mm;
      margin: 0 auto;
    }
    .cv-page {
      width: ${CV_PAGE_WIDTH_MM}mm;
      height: ${CV_PAGE_HEIGHT_MM}mm;
      max-height: ${CV_PAGE_HEIGHT_MM}mm;
      padding: ${CV_PAGE_PADDING_MM}mm;
      box-sizing: border-box;
      margin: 0 !important;
      box-shadow: none !important;
      background: #ffffff;
      overflow: hidden;
      page-break-after: always;
      break-after: page;
    }
    .cv-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    @media print {
      .cv-page {
        box-shadow: none !important;
        margin: 0 !important;
      }
    }
  `;

  void pageCount;

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(filename)}</title>
    <style>${styles}</style>
  </head>
  <body>${clone.outerHTML}</body>
</html>`;

  const iframe = document.createElement("iframe");
  iframe.setAttribute("charset", "utf-8");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "none";
  document.body.appendChild(iframe);

  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      if (iframe.parentNode) {
        document.body.removeChild(iframe);
      }
    };

    iframe.onload = () => {
      const win = iframe.contentWindow;
      const doc = iframe.contentDocument;
      if (!win || !doc) {
        cleanup();
        reject(new Error("Could not create print frame"));
        return;
      }

      win.onafterprint = () => {
        cleanup();
        resolve();
      };

      const fontsReady = doc.fonts?.ready ?? Promise.resolve();
      void fontsReady
        .then(() => {
          win.focus();
          win.print();
        })
        .catch((error) => {
          cleanup();
          reject(error);
        });
    };

    iframe.onerror = () => {
      cleanup();
      reject(new Error("Could not load print frame"));
    };

    iframe.srcdoc = html;
  });
}
