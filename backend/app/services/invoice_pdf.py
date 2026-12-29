import io

from reportlab.graphics import renderPDF
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import simpleSplit
from reportlab.pdfgen import canvas

from app.models.core import Store
from app.models.customer import Customer
from app.models.sales import Invoice


def build_invoice_pdf_bytes(inv: Invoice, store: Store | None, customer: Customer | None) -> io.BytesIO:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    width, height = A4

    # Storefront-matched Black & Gold header banner
    banner_top = height - 36
    banner_height = 74
    banner_bottom = banner_top - banner_height

    c.setFillColorRGB(0.07, 0.07, 0.07)  # #121212
    c.rect(40, banner_bottom, width - 80, banner_height, fill=1, stroke=0)

    # Gold accent bar (#FFB70F)
    c.setFillColorRGB(1.0, 0.718, 0.059)
    c.rect(40, banner_bottom, width - 80, 3, fill=1, stroke=0)

    # Left column: Store Name, wrapped Address, Phone (strictly bounded width so it never overlaps GSTIN)
    c.setFillColorRGB(1.0, 0.718, 0.059)
    c.setFont("Helvetica-Bold", 15)
    c.drawString(54, banner_top - 22, (store.legal_name or store.name) if store else "GymSporties")

    addr = ", ".join(filter(None, [store.address_line1, store.city, store.state, store.pincode])) if store else ""
    c.setFillColorRGB(0.85, 0.85, 0.85)
    c.setFont("Helvetica", 8.5)
    addr_lines = simpleSplit(addr, "Helvetica", 8.5, 325)[:2] if addr else []
    text_y = banner_top - 36
    for line in addr_lines:
        c.drawString(54, text_y, line)
        text_y -= 11
    if store and store.phone:
        c.setFillColorRGB(0.68, 0.67, 0.67)
        c.drawString(54, text_y, f"Tel: {store.phone}")

    # Right column: Invoice Type & GSTIN
    c.setFillColorRGB(1, 1, 1)
    c.setFont("Helvetica-Bold", 11)
    c.drawRightString(width - 54, banner_top - 22, "TAX INVOICE" if (store and store.is_gst_registered) else "RETAIL INVOICE")
    if store and store.is_gst_registered and store.gstin:
        c.setFillColorRGB(1.0, 0.718, 0.059)
        c.setFont("Helvetica-Bold", 9)
        c.drawRightString(width - 54, banner_top - 38, f"GSTIN: {store.gstin}")

    # Invoice & Customer Metadata + Embedded Invoice Number QR Code
    y = banner_bottom - 24
    c.setFillColorRGB(0.07, 0.07, 0.07)
    c.setFont("Helvetica-Bold", 10.5)
    c.drawString(42, y, f"Invoice No: {inv.invoice_number}")
    c.setFont("Helvetica", 9.5)
    y -= 15
    c.drawString(42, y, f"Issued: {inv.issued_at.strftime('%d %b %Y, %I:%M:%S %p %Z')}")
    y -= 15
    c.drawString(42, y, f"Billed To: {(customer.full_name if customer else None) or 'Customer'}  |  {customer.mobile if customer else ''}")
    y -= 15
    c.drawString(42, y, f"Type: {inv.invoice_type}  |  Status: {inv.status}")

    # QR Code containing the Invoice Number (for instant POS/Return lookup)
    qr_widget = QrCodeWidget(inv.invoice_number)
    bounds = qr_widget.getBounds()
    qr_size = 62
    w_box = bounds[2] - bounds[0]
    h_box = bounds[3] - bounds[1]
    d = Drawing(qr_size, qr_size, transform=[qr_size / w_box, 0, 0, qr_size / h_box, 0, 0])
    d.add(qr_widget)
    renderPDF.draw(d, c, width - 106, banner_bottom - 78)
    c.setFont("Helvetica", 7)
    c.setFillColorRGB(0.35, 0.35, 0.35)
    c.drawCentredString(width - 75, banner_bottom - 87, inv.invoice_number)

    # Table Header
    y = banner_bottom - 104
    c.setFillColorRGB(0.11, 0.11, 0.11)  # #1C1B1B
    c.rect(40, y - 6, width - 80, 22, fill=1, stroke=0)
    c.setFillColorRGB(1.0, 0.718, 0.059)  # Gold header text
    c.setFont("Helvetica-Bold", 9)
    c.drawString(48, y + 1, "Item & SKU")
    c.drawString(290, y + 1, "HSN")
    c.drawRightString(360, y + 1, "Qty")
    c.drawRightString(440, y + 1, "Rate (INR)")
    c.drawRightString(width - 48, y + 1, "Total (INR)")

    y -= 24
    c.setFillColorRGB(0.07, 0.07, 0.07)
    c.setFont("Helvetica", 9)
    for it in inv.items:
        if y < 140:
            c.showPage()
            y = height - 60
        c.drawString(48, y, f"{it.name_snapshot[:40]} ({it.sku_snapshot})")
        c.drawString(290, y, it.hsn_snapshot or "-")
        c.drawRightString(360, y, str(it.quantity))
        c.drawRightString(440, y, f"{it.unit_applied_price_paise / 100:,.2f}")
        c.drawRightString(width - 48, y, f"{it.line_total_paise / 100:,.2f}")
        c.setStrokeColorRGB(0.88, 0.88, 0.88)
        c.line(40, y - 6, width - 40, y - 6)
        y -= 19

    # Totals summary
    y -= 12
    c.setStrokeColorRGB(0.2, 0.2, 0.2)
    c.line(300, y + 10, width - 40, y + 10)
    rows = [
        ("Subtotal (Regular)", f"INR {inv.subtotal_paise / 100:,.2f}"),
        ("Member Savings", f"- INR {inv.member_savings_paise / 100:,.2f}"),
        ("Discounts", f"- INR {inv.discount_paise / 100:,.2f}"),
    ]
    if store and store.is_gst_registered:
        rows.extend([
            ("Taxable Value", f"INR {inv.taxable_paise / 100:,.2f}"),
            ("GST Included", f"INR {inv.tax_paise / 100:,.2f}"),
        ])
    c.setFont("Helvetica", 9)
    c.setFillColorRGB(0.15, 0.15, 0.15)
    for label, val in rows:
        c.drawString(305, y, label)
        c.drawRightString(width - 48, y, val)
        y -= 15

    # Highlighted Total Payable bar
    y -= 6
    c.setFillColorRGB(0.07, 0.07, 0.07)
    c.rect(300, y - 6, width - 340, 22, fill=1, stroke=0)
    c.setFillColorRGB(1.0, 0.718, 0.059)
    c.setFont("Helvetica-Bold", 11)
    c.drawString(308, y + 1, "Total Payable")
    c.drawRightString(width - 48, y + 1, f"INR {inv.total_paise / 100:,.2f}")

    y -= 22
    c.setFillColorRGB(0.15, 0.15, 0.15)
    c.setFont("Helvetica", 9)
    c.drawString(305, y, f"Paid: INR {inv.paid_paise / 100:,.2f}")
    c.drawRightString(width - 48, y, f"Credit Due: INR {inv.credit_due_paise / 100:,.2f}")

    if store and store.receipt_footer:
        c.setFont("Helvetica-Oblique", 8.5)
        c.setFillColorRGB(0.35, 0.35, 0.35)
        c.drawCentredString(width / 2, 48, store.receipt_footer)

    c.save()
    buf.seek(0)
    return buf
