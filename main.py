import json
import os
import sqlite3
import uuid
from pathlib import Path
from typing import List, Optional, Union
from urllib.parse import urlparse

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field


# =====================================================
# CONFIGURATION
# =====================================================

BASE_DIR = Path(__file__).resolve().parent

# Render Persistent Disk ব্যবহার করলে DATABASE_PATH
# environment variable হবে /var/data/shop_uae.db
DATABASE_PATH = Path(
    os.getenv("DATABASE_PATH", str(BASE_DIR / "shop_uae.db"))
)
DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)

UPLOAD_DIR = Path(
    os.getenv("UPLOAD_DIR", str(BASE_DIR / "uploads"))
)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

MAX_IMAGE_SIZE = 10 * 1024 * 1024

ALLOWED_IMAGE_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
}

app = FastAPI(
    title="Shop UAE API",
    version="2.0.0",
    description="Shop UAE Sales, Products, Stock and Image API",
)


# =====================================================
# CORS
# =====================================================

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://shop-uae-khorshed-8896.netlify.app",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://192.168.1.32:5173",
    ],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


# =====================================================
# DATABASE
# =====================================================

def get_connection():
    conn = sqlite3.connect(
        str(DATABASE_PATH),
        timeout=30,
    )
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def initialize_database():
    conn = get_connection()

    try:
        conn.execute("PRAGMA journal_mode = WAL")

        conn.executescript("""
            CREATE TABLE IF NOT EXISTS products (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                price REAL NOT NULL DEFAULT 0,
                selling_price REAL NOT NULL DEFAULT 0,
                purchase_price REAL NOT NULL DEFAULT 0,
                stock INTEGER NOT NULL DEFAULT 0,
                received_qty INTEGER NOT NULL DEFAULT 0,
                sold_qty INTEGER NOT NULL DEFAULT 0,
                sku TEXT,
                category TEXT DEFAULT '',
                description TEXT DEFAULT '',
                image_url TEXT DEFAULT '',
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS sales (
                id TEXT PRIMARY KEY,
                invoice_number TEXT NOT NULL UNIQUE,
                customer_name TEXT DEFAULT 'Walk-in Customer',
                payment_method TEXT DEFAULT 'cash',
                helper_name TEXT DEFAULT 'Sales',
                items TEXT NOT NULL,
                total REAL NOT NULL DEFAULT 0,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS stock_movements (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                product_id INTEGER NOT NULL,
                product_name TEXT NOT NULL,
                movement_type TEXT NOT NULL,
                quantity_change INTEGER NOT NULL,
                balance_after INTEGER NOT NULL,
                helper_name TEXT DEFAULT 'Helper',
                note TEXT DEFAULT '',
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            );

            CREATE INDEX IF NOT EXISTS idx_sales_invoice
            ON sales(invoice_number);

            CREATE INDEX IF NOT EXISTS idx_movements_product
            ON stock_movements(product_id);
        """)

        conn.commit()

    finally:
        conn.close()


initialize_database()


# =====================================================
# STATIC IMAGE STORAGE
# =====================================================

app.mount(
    "/uploads",
    StaticFiles(directory=str(UPLOAD_DIR)),
    name="uploads",
)


# =====================================================
# PYDANTIC MODELS
# =====================================================

class ProductCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)

    sku: Optional[str] = None
    category: Optional[str] = None
    description: Optional[str] = None

    price: float = Field(default=0, ge=0)
    selling_price: Optional[float] = Field(default=None, ge=0)
    purchase_price: float = Field(default=0, ge=0)

    stock: Optional[int] = Field(default=None, ge=0)
    opening_stock: Optional[int] = Field(default=None, ge=0)

    image_url: Optional[str] = None
    helper_name: Optional[str] = "Admin"


class ProductUpdate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=200)
    sku: Optional[str] = None
    category: Optional[str] = None
    description: Optional[str] = None

    price: Optional[float] = Field(default=None, ge=0)
    selling_price: Optional[float] = Field(default=None, ge=0)
    purchase_price: Optional[float] = Field(default=None, ge=0)

    stock: Optional[int] = Field(default=None, ge=0)
    image_url: Optional[str] = None


class SaleItem(BaseModel):
    product_id: Union[int, str]
    quantity: int = Field(default=1, ge=1)


class SaleCreate(BaseModel):
    invoice_number: Optional[str] = None
    customer_name: Optional[str] = "Walk-in Customer"
    payment_method: Optional[str] = "cash"
    helper_name: Optional[str] = "Sales"

    items: List[SaleItem] = Field(default_factory=list)

    total: Optional[float] = Field(default=None, ge=0)


class StockAdjustRequest(BaseModel):
    product_id: int
    quantity_change: int = Field(..., ne=0)
    movement_type: Optional[str] = "helper_update"
    helper_name: Optional[str] = "Helper"
    note: Optional[str] = ""


# =====================================================
# DATABASE HELPERS
# =====================================================

def product_to_dict(row):
    if row is None:
        return None

    item = dict(row)
    item["stock_quantity"] = item["stock"]
    return item


def record_movement(
    conn,
    product_id,
    product_name,
    movement_type,
    quantity_change,
    balance_after,
    helper_name="Helper",
    note="",
):
    cursor = conn.execute(
        """
        INSERT INTO stock_movements (
            product_id,
            product_name,
            movement_type,
            quantity_change,
            balance_after,
            helper_name,
            note
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            product_id,
            product_name,
            movement_type,
            quantity_change,
            balance_after,
            helper_name or "Helper",
            note or "",
        ),
    )

    return cursor.lastrowid


def delete_local_image(image_url):
    if not image_url:
        return

    try:
        parsed = urlparse(image_url)
        path = parsed.path

        if not path.startswith("/uploads/"):
            return

        filename = Path(path).name

        if not filename:
            return

        image_path = UPLOAD_DIR / filename

        if image_path.exists() and image_path.is_file():
            image_path.unlink()

    except Exception:
        pass


def find_product(conn, product_id):
    value = str(product_id).strip()

    if value.isdigit():
        row = conn.execute(
            "SELECT * FROM products WHERE id = ?",
            (int(value),),
        ).fetchone()

        if row:
            return row

    return conn.execute(
        "SELECT * FROM products WHERE sku = ?",
        (value,),
    ).fetchone()


# =====================================================
# ROOT AND HEALTH
# =====================================================

@app.get("/")
def root():
    return {
        "status": "ok",
        "message": "Shop UAE backend is running",
        "version": "2.0.0",
    }


@app.get("/health")
def health():
    try:
        conn = get_connection()
        conn.execute("SELECT 1")
        conn.close()

        return {
            "status": "ok",
            "database": "connected",
        }

    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=f"Database error: {str(error)}",
        )


# =====================================================
# PRODUCTS
# =====================================================

@app.get("/products")
def list_products():
    conn = get_connection()

    try:
        rows = conn.execute(
            "SELECT * FROM products ORDER BY id DESC"
        ).fetchall()

        return [
            product_to_dict(row)
            for row in rows
        ]

    finally:
        conn.close()


@app.get("/products/{product_id}")
def get_product(product_id: int):
    conn = get_connection()

    try:
        row = conn.execute(
            "SELECT * FROM products WHERE id = ?",
            (product_id,),
        ).fetchone()

        if not row:
            raise HTTPException(
                status_code=404,
                detail="Product not found",
            )

        return product_to_dict(row)

    finally:
        conn.close()


@app.post("/products", status_code=201)
def create_product(payload: ProductCreate):
    name = payload.name.strip()

    if not name:
        raise HTTPException(
            status_code=422,
            detail="Product name is required",
        )

    final_stock = (
        payload.stock
        if payload.stock is not None
        else (
            payload.opening_stock
            if payload.opening_stock is not None
            else 0
        )
    )

    final_price = (
        payload.selling_price
        if payload.selling_price is not None
        else payload.price
    )

    conn = get_connection()

    try:
        cursor = conn.execute(
            """
            INSERT INTO products (
                name,
                price,
                selling_price,
                purchase_price,
                stock,
                received_qty,
                sold_qty,
                sku,
                category,
                description,
                image_url
            )
            VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
            """,
            (
                name,
                final_price,
                final_price,
                payload.purchase_price,
                final_stock,
                final_stock,
                payload.sku or "",
                payload.category or "",
                payload.description or "",
                payload.image_url or "",
            ),
        )

        product_id = cursor.lastrowid

        if final_stock > 0:
            record_movement(
                conn=conn,
                product_id=product_id,
                product_name=name,
                movement_type="opening_stock",
                quantity_change=final_stock,
                balance_after=final_stock,
                helper_name=payload.helper_name,
                note="Initial / Opening stock",
            )

        conn.commit()

        row = conn.execute(
            "SELECT * FROM products WHERE id = ?",
            (product_id,),
        ).fetchone()

        return product_to_dict(row)

    except HTTPException:
        conn.rollback()
        raise

    except Exception:
        conn.rollback()
        raise

    finally:
        conn.close()


@app.patch("/products/{product_id}")
@app.put("/products/{product_id}")
def update_product(product_id: int, payload: ProductUpdate):
    conn = get_connection()

    try:
        row = conn.execute(
            "SELECT * FROM products WHERE id = ?",
            (product_id,),
        ).fetchone()

        if not row:
            raise HTTPException(
                status_code=404,
                detail="Product not found",
            )

        old_product = dict(row)
        updates = payload.model_dump(exclude_unset=True)

        if "name" in updates:
            if updates["name"] is None or not updates["name"].strip():
                raise HTTPException(
                    status_code=422,
                    detail="Product name cannot be empty",
                )

            updates["name"] = updates["name"].strip()

        old_stock = int(old_product["stock"])
        new_stock = updates.get("stock", old_stock)

        if new_stock is None:
            new_stock = old_stock

        stock_difference = int(new_stock) - old_stock

        final_selling_price = updates.get(
            "selling_price",
            updates.get(
                "price",
                old_product["selling_price"],
            ),
        )

        updates["selling_price"] = final_selling_price
        updates["price"] = final_selling_price

        old_image = old_product.get("image_url") or ""
        new_image = updates.get("image_url", old_image) or ""

        allowed_fields = {
            "name",
            "sku",
            "category",
            "description",
            "price",
            "selling_price",
            "purchase_price",
            "stock",
            "image_url",
        }

        updates = {
            key: value
            for key, value in updates.items()
            if key in allowed_fields
        }

        updates["stock"] = int(new_stock)

        set_clause = ", ".join(
            f"{key} = ?" for key in updates
        )

        values = list(updates.values())
        values.append(product_id)

        conn.execute(
            f"UPDATE products SET {set_clause} WHERE id = ?",
            values,
        )

        if stock_difference != 0:
            received_qty = int(old_product["received_qty"])

            if stock_difference > 0:
                received_qty += stock_difference

            conn.execute(
                """
                UPDATE products
                SET received_qty = ?
                WHERE id = ?
                """,
                (received_qty, product_id),
            )

            record_movement(
                conn=conn,
                product_id=product_id,
                product_name=updates.get(
                    "name",
                    old_product["name"],
                ),
                movement_type="edit_stock",
                quantity_change=stock_difference,
                balance_after=int(new_stock),
                helper_name="Admin",
                note="Product stock edited",
            )

        conn.commit()

        if old_image and old_image != new_image:
            delete_local_image(old_image)

        updated = conn.execute(
            "SELECT * FROM products WHERE id = ?",
            (product_id,),
        ).fetchone()

        return product_to_dict(updated)

    except HTTPException:
        conn.rollback()
        raise

    except Exception:
        conn.rollback()
        raise

    finally:
        conn.close()


@app.delete("/products/{product_id}")
def delete_product(product_id: int):
    conn = get_connection()

    try:
        row = conn.execute(
            "SELECT * FROM products WHERE id = ?",
            (product_id,),
        ).fetchone()

        if not row:
            raise HTTPException(
                status_code=404,
                detail="Product not found",
            )

        product = dict(row)

        conn.execute(
            "DELETE FROM products WHERE id = ?",
            (product_id,),
        )

        conn.commit()

        delete_local_image(product.get("image_url"))

        return {
            "status": "deleted",
            "id": product_id,
            "name": product["name"],
        }

    except HTTPException:
        conn.rollback()
        raise

    except Exception:
        conn.rollback()
        raise

    finally:
        conn.close()


# =====================================================
# SALES
# =====================================================

@app.get("/sales")
def list_sales():
    conn = get_connection()

    try:
        rows = conn.execute(
            "SELECT * FROM sales ORDER BY created_at DESC"
        ).fetchall()

        result = []

        for row in rows:
            item = dict(row)

            try:
                item["items"] = json.loads(item["items"])
            except Exception:
                item["items"] = []

            item["total_amount"] = item["total"]

            result.append(item)

        return result

    finally:
        conn.close()


@app.post("/sales", status_code=201)
def create_sale(payload: SaleCreate):
    if not payload.items:
        raise HTTPException(
            status_code=422,
            detail="At least one sale item is required",
        )

    invoice = (
        payload.invoice_number.strip()
        if payload.invoice_number
        else f"INV-{uuid.uuid4().hex[:10].upper()}"
    )

    if not invoice:
        raise HTTPException(
            status_code=422,
            detail="Invoice number is required",
        )

    conn = get_connection()

    try:
        existing = conn.execute(
            "SELECT id FROM sales WHERE invoice_number = ?",
            (invoice,),
        ).fetchone()

        if existing:
            raise HTTPException(
                status_code=409,
                detail="Invoice number already exists",
            )

        computed_total = 0.0
        saved_items = []

        for sale_item in payload.items:
            product = find_product(
                conn,
                sale_item.product_id,
            )

            if not product:
                raise HTTPException(
                    status_code=404,
                    detail=f"Product not found: {sale_item.product_id}",
                )

            available_stock = int(product["stock"])
            qty = int(sale_item.quantity)

            if qty > available_stock:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"Not enough stock for {product['name']}. "
                        f"Available: {available_stock}, requested: {qty}"
                    ),
                )

            price = float(product["selling_price"])
            computed_total += price * qty

            saved_items.append({
                "product_id": product["id"],
                "product_name": product["name"],
                "sku": product["sku"],
                "quantity": qty,
                "price": price,
                "subtotal": price * qty,
            })

        final_total = (
            payload.total
            if payload.total is not None
            else computed_total
        )

        for sale_item in payload.items:
            product = find_product(
                conn,
                sale_item.product_id,
            )

            qty = int(sale_item.quantity)
            new_stock = int(product["stock"]) - qty

            conn.execute(
                """
                UPDATE products
                SET stock = ?,
                    sold_qty = sold_qty + ?
                WHERE id = ?
                """,
                (
                    new_stock,
                    qty,
                    product["id"],
                ),
            )

            record_movement(
                conn=conn,
                product_id=product["id"],
                product_name=product["name"],
                movement_type="sale",
                quantity_change=-qty,
                balance_after=new_stock,
                helper_name=payload.helper_name or "Sales",
                note=f"Invoice {invoice}",
            )

        sale_id = str(uuid.uuid4())

        conn.execute(
            """
            INSERT INTO sales (
                id,
                invoice_number,
                customer_name,
                payment_method,
                helper_name,
                items,
                total
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                sale_id,
                invoice,
                payload.customer_name or "Walk-in Customer",
                payload.payment_method or "cash",
                payload.helper_name or "Sales",
                json.dumps(saved_items),
                final_total,
            ),
        )

        conn.commit()

        return {
            "id": sale_id,
            "invoice_number": invoice,
            "customer_name": payload.customer_name or "Walk-in Customer",
            "payment_method": payload.payment_method or "cash",
            "helper_name": payload.helper_name or "Sales",
            "items": saved_items,
            "total": final_total,
            "total_amount": final_total,
            "status": "completed",
        }

    except HTTPException:
        conn.rollback()
        raise

    except sqlite3.IntegrityError:
        conn.rollback()
        raise HTTPException(
            status_code=409,
            detail="Invoice number already exists",
        )

    except Exception:
        conn.rollback()
        raise

    finally:
        conn.close()


# =====================================================
# STOCK MOVEMENTS
# =====================================================

@app.get("/stock/movements")
def list_stock_movements():
    conn = get_connection()

    try:
        rows = conn.execute(
            """
            SELECT *
            FROM stock_movements
            ORDER BY id DESC
            """
        ).fetchall()

        return [dict(row) for row in rows]

    finally:
        conn.close()


@app.post("/stock/adjust", status_code=201)
def adjust_stock(payload: StockAdjustRequest):
    conn = get_connection()

    try:
        row = conn.execute(
            "SELECT * FROM products WHERE id = ?",
            (payload.product_id,),
        ).fetchone()

        if not row:
            raise HTTPException(
                status_code=404,
                detail="Product not found",
            )

        product = dict(row)

        old_stock = int(product["stock"])
        change = int(payload.quantity_change)
        new_stock = old_stock + change

        if new_stock < 0:
            raise HTTPException(
                status_code=400,
                detail="Stock cannot be negative",
            )

        conn.execute(
            """
            UPDATE products
            SET stock = ?,
                received_qty = received_qty + ?
            WHERE id = ?
            """,
            (
                new_stock,
                max(change, 0),
                payload.product_id,
            ),
        )

        record_movement(
            conn=conn,
            product_id=payload.product_id,
            product_name=product["name"],
            movement_type=payload.movement_type or "helper_update",
            quantity_change=change,
            balance_after=new_stock,
            helper_name=payload.helper_name or "Helper",
            note=payload.note or "",
        )

        conn.commit()

        return {
            "product_id": payload.product_id,
            "product_name": product["name"],
            "new_stock_quantity": new_stock,
            "quantity_change": change,
            "status": "success",
        }

    except HTTPException:
        conn.rollback()
        raise

    except Exception:
        conn.rollback()
        raise

    finally:
        conn.close()


# =====================================================
# PRODUCT IMAGE COMPATIBILITY
# =====================================================

@app.get("/products/{product_id}/images")
def get_product_images(product_id: int):
    conn = get_connection()

    try:
        product = conn.execute(
            "SELECT * FROM products WHERE id = ?",
            (product_id,),
        ).fetchone()

        if not product:
            raise HTTPException(
                status_code=404,
                detail="Product not found",
            )

        if not product["image_url"]:
            return []

        return [{
            "id": product["id"],
            "product_id": product["id"],
            "image_url": product["image_url"],
            "is_primary": True,
        }]

    finally:
        conn.close()


# =====================================================
# IMAGE UPLOAD
# =====================================================

@app.post("/upload")
async def upload_photo(file: UploadFile = File(...)):
    if not file.filename:
        raise HTTPException(
            status_code=400,
            detail="No filename provided",
        )

    if file.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(
            status_code=400,
            detail="Only JPG, PNG, WEBP and GIF images are allowed",
        )

    content = await file.read(MAX_IMAGE_SIZE + 1)

    if not content:
        raise HTTPException(
            status_code=400,
            detail="Empty image file",
        )

    if len(content) > MAX_IMAGE_SIZE:
        raise HTTPException(
            status_code=413,
            detail="Image size cannot exceed 10 MB",
        )

    extension = Path(file.filename).suffix.lower()

    allowed_extensions = {
        ".jpg",
        ".jpeg",
        ".png",
        ".webp",
        ".gif",
    }

    if extension not in allowed_extensions:
        extension = ".jpg"

    filename = f"{uuid.uuid4().hex}{extension}"
    file_path = UPLOAD_DIR / filename

    try:
        file_path.write_bytes(content)

    except OSError:
        raise HTTPException(
            status_code=500,
            detail="Could not save image",
        )

    return {
        "filename": filename,
        "url": f"/uploads/{filename}",
        "size": len(content),
        "status": "uploaded",
    }


# =====================================================
# DELETE IMAGE FILE
# =====================================================

@app.delete("/uploads/{filename}")
def delete_uploaded_image(filename: str):
    safe_name = Path(filename).name

    if safe_name != filename:
        raise HTTPException(
            status_code=400,
            detail="Invalid filename",
        )

    file_path = UPLOAD_DIR / safe_name

    if not file_path.exists():
        raise HTTPException(
            status_code=404,
            detail="Image not found",
        )

    file_path.unlink()

    return {
        "status": "deleted",
        "filename": safe_name,
    }