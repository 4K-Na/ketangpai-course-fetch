#!/usr/bin/env python3
"""bin/pdf2txt.py — 把课件转成可检索文本（做题找依据时用）

用法:
    python pdf2txt.py <课件目录或文件> [输出目录]

支持 .pdf（PyMuPDF）与 .pptx/.ppsx（python-pptx）。
输出为同名 .txt，按页/按幻灯片分段，便于 grep 定位原文。

依赖: pymupdf (fitz)、python-pptx —— 只用标准库的部分不受影响：
      缺哪个库就跳对应格式，并在结尾汇总跳过项。
"""

import os
import sys

def pdf_to_text(path):
    import pymupdf  # 新版包名；老环境可用 import fitz
    doc = pymupdf.open(path)
    out = []
    for i, page in enumerate(doc, 1):
        out.append(f"\n=== 第{i}页 ===\n{page.get_text('text')}")
    pages = len(doc)
    doc.close()
    return "".join(out), pages

def pptx_to_text(path):
    from pptx import Presentation
    prs = Presentation(path)
    out = []
    for i, slide in enumerate(prs.slides, 1):
        out.append(f"\n=== 第{i}页 ===")
        for shape in slide.shapes:
            if shape.has_text_frame:
                text = shape.text_frame.text.strip()
                if text:
                    out.append(text)
            if getattr(shape, "has_table", False) and shape.has_table:
                for row in shape.table.rows:
                    cells = [c.text.strip() for c in row.cells]
                    if any(cells):
                        out.append(" | ".join(cells))
        out.append("")
    return "".join(out), len(prs.slides)

def convert(src, out_dir):
    targets = []
    if os.path.isfile(src):
        targets = [src]
    else:
        for root, _dirs, files in os.walk(src):
            for f in files:
                if f.lower().endswith((".pdf", ".pptx", ".ppsx")):
                    targets.append(os.path.join(root, f))
    os.makedirs(out_dir, exist_ok=True)

    done, skipped = 0, []
    for p in targets:
        name = os.path.splitext(os.path.basename(p))[0] + ".txt"
        dst = os.path.join(out_dir, name)
        try:
            if p.lower().endswith(".pdf"):
                text, n = pdf_to_text(p)
                unit = "页"
            else:
                text, n = pptx_to_text(p)
                unit = "幻灯片"
            with open(dst, "w", encoding="utf-8") as fh:
                fh.write(text)
            ratio = len(text.strip()) / max(n, 1)
            print(f"ok  {os.path.basename(p)}: {n} {unit}, {len(text)} 字符 ({ratio:.0f}/{'页' if unit == '页' else '张'})")
            if ratio < 40:
                print(f"    提示: 文字密度偏低，可能是扫描版/纯图片 PDF，需要 OCR")
            done += 1
        except ImportError as e:
            skipped.append((p, f"缺库: {e.name}"))
        except Exception as e:  # noqa: BLE001
            skipped.append((p, str(e)[:120]))

    print(f"\n完成 {done}/{len(targets)}，输出目录 {out_dir}")
    for p, why in skipped:
        print(f"  跳过 {os.path.basename(p)}: {why}")

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    src = sys.argv[1]
    out_dir = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.getcwd(), "text")
    convert(src, out_dir)
