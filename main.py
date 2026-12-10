
import math
import os
import sqlite3
import uuid
from contextlib import asynccontextmanager
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator


def to_clean_float(val: Any, default: float = 0.0) -> float:
    if val is None or val == "":
        return default
    try:
        num = float(val)
        return default if math.isnan(num) or math.isinf(num) else num
    except (TypeError, ValueError):
        return default


def resolve_db_path() -> str:
    env_path = os.getenv("DATABASE_PATH", "").strip()
    candidates = [env_path] if env_path else []
    base_dir = os.path.dirname(os.path.abspath(__file__))
    candidates.extend([
        os.path.join(base_dir, "shop_uae.db"),
        "/tmp/shop_uae.db",
    ])
    for candidate in candidates:
        if not candidate:
            continue
        abs_path = os.path.abspath(candidate)
        parent = os.path.dirname(abs_path)
        try:
            if parent:
                os.makedirs(parent, exist_ok=True)
            test_conn = sqlite3.connect(abs_path, timeout=10)
            test_conn.execute("SELECT 1")
            test_conn.close()
            return abs_path
        except Exception:
            continue
    return "/tmp/shop_uae.db"


def resolve_upload_dir() -> str:
    env_dir = os.getenv("UPLOAD_DIR", "").strip()
    base_dir = os.path.dirname(os.path.abspath(__file__))
    candidates = [env_dir] if env_dir else []
    candidates.extend([
        os.path.join(base_dir, "uploads"),
        "/tmp/uploads",
    ])
    for candidate in candidates:
        if not candidate:
            continue
        abs_dir = os.path.abspath(candidate)
        try:
            os.makedirs(abs_dir, exist_ok=True)
            return abs_dir
        except Exception:
            continue
    os.makedirs("/tmp/uploads", exist_ok=True)
    return "/tmp/uploads"


DB_PATH = resolve_db_path()
UPLOAD_DIR = resolve_upload_dir()


def get_conn() -> sqlite3.Connection:
    parent = os.path.dirname(DB_PATH)
    if parent:
        os.makedirs(parent, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db() -> None:
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS products (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                sku TEXT UNIQUE,
                name TEXT NOT NULL,
                category TEXT DEFAULT 'General',
                unit TEXT DEFAULT 'pcs',
                cost_price REAL NOT NULL DEFAULT 0.0,
                sale_price REAL NOT NULL DEFAULT 0.0,
                stock_qty REAL NOT NULL DEFAULT 0.0,
                reorder_level REAL NOT NULL DEFAULT 0.0,
                image_url TEXT DEFAULT '',
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS sales (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                invoice_no TEXT UNIQUE NOT NULL,
                customer_name TEXT DEFAULT 'Walk-in Customer',
                customer_phone TEXT DEFAULT '',
                payment_method TEXT DEFAULT 'Cash',
                subtotal REAL NOT NULL DEFAULT 0.0,
                discount REAL NOT NULL DEFAULT 0.0,
                total_amount REAL NOT NULL DEFAULT 0.0,
                notes TEXT DEFAULT '',
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS sale_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                sale_id INTEGER NOT NULL,
                product_id INTEGER NOT NULL,
                product_name TEXT NOT NULL,
                quantity REAL NOT NULL,
                unit_price REAL NOT NULL,
                line_total REAL NOT NULL,
                FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE,
                FOREIGN KEY (product_id) REFERENCES products(id)
            );

            CREATE TABLE IF NOT EXISTS stock_movements (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                product_id INTEGER NOT NULL,
                product_name TEXT NOT NULL,
                movement_type TEXT NOT NULL,
                quantity_delta REAL NOT NULL,
                balance_after REAL NOT NULL,
                reference TEXT DEFAULT '',
                note TEXT DEFAULT '',
                created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (product_id) REFERENCES products(id)
            );
            """
        )
        conn.commit()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="Al Noor Trading UAE API",
    version="1.0.1",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

os.makedirs(UPLOAD_DIR, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")


class ProductCreate(BaseModel):
    sku: Optional[str] = None
    name: str = Field(..., min_length=1)
    category: str = "General"
    unit: str = "pcs"
    cost_price: float = 0.0
    sale_price: float = 0.0
    stock_qty: float = 0.0
    reorder_level: float = 0.0
    image_url: str = ""
    is_active: bool = True

    @field_validator("cost_price", "sale_price", "stock_qty", "reorder_level", mode="before")
    @classmethod
    def clean_numbers(cls, v: Any) -> float:
        return to_clean_float(v, 0.0)


class ProductUpdate(BaseModel):
    sku: Optional[str] = None
    name: Optional[str] = None
    category: Optional[str] = None
    unit: Optional[str] = None
    cost_price: Optional[float] = None
    sale_price: Optional[float] = None
    stock_qty: Optional[float] = None
    reorder_level: Optional[float] = None
    image_url: Optional[str] = None
    is_active: Optional[bool] = None

    @field_validator("cost_price", "sale_price", "stock_qty", "reorder_level", mode="before")
    @classmethod
    def clean_opt_numbers(cls, v: Any) -> Optional[float]:
        if v is None:
            return None
        return to_clean_float(v, 0.0)


class StockMovementCreate(BaseModel):
    product_id: int
    movement_type: str = Field(..., description="IN, OUT, or ADJUST")
    quantity: float
    reference: str = ""
    note: str = ""

    @field_validator("quantity", mode="before")
    @classmethod
    def clean_qty(cls, v: Any) -> float:
        return to_clean_float(v, 0.0)


class SaleItemInput(BaseModel):
    product_id: int
    quantity: float = Field(..., gt=0)
    unit_price: Optional[float] = None

    @field_validator("quantity", mode="before")
    @classmethod
    def clean_item_qty(cls, v: Any) -> float:
        return to_clean_float(v, 1.0)

    @field_validator("unit_price", mode="before")
    @classmethod
    def clean_unit_price(cls, v: Any) -> Optional[float]:
        if v is None or v == "":
            return None
        return to_clean_float(v, 0.0)


class SaleCreate(BaseModel):
    customer_name: str = "Walk-in Customer"
    customer_phone: str = ""
    payment_method: str = "Cash"
    discount: float = 0.0
    notes: str = ""
    items: List[SaleItemInput] = Field(..., min_length=1)

    @field_validator("discount", mode="before")
    @classmethod
    def clean_discount(cls, v: Any) -> float:
        return to_clean_float(v, 0.0)


def row_to_dict(row: sqlite3.Row) -> Dict[str, Any]:
    data = dict(row)
    if "is_active" in data:
        data["is_active"] = bool(data["is_active"])
    return data


def record_stock_movement(
    conn: sqlite3.Connection,
    product_id: int,
    product_name: str,
    movement_type: str,
    quantity_delta: float,
    balance_after: float,
    reference: str = "",
    note: str = "",
) -> None:
    conn.execute(
        """
        INSERT INTO stock_movements (
            product_id, product_name, movement_type, quantity_delta,
            balance_after, reference, note
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            product_id,
            product_name,
            movement_type,
            quantity_delta,
            balance_after,
            reference,
            note,
        ),
    )


@app.get("/")
def root() -> Dict[str, Any]:
    return {
        "service": "Al Noor Trading UAE API",
        "status": "running",
        "db_path": DB_PATH,
        "endpoints": ["/health", "/products", "/sales", "/stock/movements", "/upload"],
    }


@app.get("/health")
def health() -> Dict[str, Any]:
    try:
        init_db()
        with get_conn() as conn:
            conn.execute("SELECT 1").fetchone()
        return {"status": "ok", "database": "connected", "db_path": DB_PATH}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Health check failed: {exc}")


@app.get("/products")
def list_products(
    search: Optional[str] = Query(default=None),
    include_inactive: bool = Query(default=False),
) -> List[Dict[str, Any]]:
    init_db()
    with get_conn() as conn:
        query = "SELECT * FROM products WHERE 1=1"
        params: List[Any] = []

        if not include_inactive:
            query += " AND is_active = 1"

        if search and search.strip():
            term = f"%{search.strip()}%"
            query += " AND (name LIKE ? OR COALESCE(sku, '') LIKE ? OR category LIKE ?)"
            params.extend([term, term, term])

        query += " ORDER BY id DESC"
        rows = conn.execute(query, params).fetchall()
        return [row_to_dict(r) for r in rows]


@app.get("/products/{product_id}")
def get_product(product_id: int) -> Dict[str, Any]:
    init_db()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Product not found")
        return row_to_dict(row)


@app.post("/products", status_code=201)
def create_product(payload: ProductCreate) -> Dict[str, Any]:
    init_db()
    sku_value = payload.sku.strip() if payload.sku and payload.sku.strip() else None
    name_value = payload.name.strip()
    if not name_value:
        raise HTTPException(status_code=400, detail="Product name is required")

    with get_conn() as conn:
        try:
            cur = conn.execute(
                """
                INSERT INTO products (
                    sku, name, category, unit, cost_price, sale_price,
                    stock_qty, reorder_level, image_url, is_active
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    sku_value,
                    name_value,
                    payload.category.strip() or "General",
                    payload.unit.strip() or "pcs",
                    payload.cost_price,
                    payload.sale_price,
                    payload.stock_qty,
                    payload.reorder_level,
                    payload.image_url.strip(),
                    1 if payload.is_active else 0,
                ),
            )
            product_id = cur.lastrowid
            if product_id is None:
                raise HTTPException(status_code=500, detail="Failed to retrieve created product ID")
            if payload.stock_qty != 0:
                record_stock_movement(
                    conn=conn,
                    product_id=product_id,
                    product_name=name_value,
                    movement_type="INITIAL",
                    quantity_delta=payload.stock_qty,
                    balance_after=payload.stock_qty,
                    reference="NEW_PRODUCT",
                    note="Initial stock on product creation",
                )
            conn.commit()
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=400, detail=f"Product error: {exc}")
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Create product error: {exc}")

        row = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=500, detail="Created product not found")
        return row_to_dict(row)


@app.put("/products/{product_id}")
@app.patch("/products/{product_id}")
def update_product(product_id: int, payload: ProductUpdate) -> Dict[str, Any]:
    init_db()
    with get_conn() as conn:
        existing = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Product not found")

        updates: List[str] = []
        params: List[Any] = []

        if payload.sku is not None:
            updates.append("sku = ?")
            params.append(payload.sku.strip() if payload.sku.strip() else None)
        if payload.name is not None:
            updates.append("name = ?")
            params.append(payload.name.strip())
        if payload.category is not None:
            updates.append("category = ?")
            params.append(payload.category.strip())
        if payload.unit is not None:
            updates.append("unit = ?")
            params.append(payload.unit.strip())
        if payload.cost_price is not None:
            updates.append("cost_price = ?")
            params.append(payload.cost_price)
        if payload.sale_price is not None:
            updates.append("sale_price = ?")
            params.append(payload.sale_price)
        if payload.stock_qty is not None:
            updates.append("stock_qty = ?")
            params.append(payload.stock_qty)
        if payload.reorder_level is not None:
            updates.append("reorder_level = ?")
            params.append(payload.reorder_level)
        if payload.image_url is not None:
            updates.append("image_url = ?")
            params.append(payload.image_url.strip())
        if payload.is_active is not None:
            updates.append("is_active = ?")
            params.append(1 if payload.is_active else 0)

        if updates:
            params.append(product_id)
            try:
                conn.execute(
                    f"UPDATE products SET {', '.join(updates)} WHERE id = ?",
                    params,
                )
                conn.commit()
            except sqlite3.IntegrityError as exc:
                raise HTTPException(status_code=400, detail=f"Update error: {exc}")

        row = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        return row_to_dict(row)


@app.delete("/products/{product_id}")
def delete_product(product_id: int) -> Dict[str, Any]:
    init_db()
    with get_conn() as conn:
        existing = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Product not found")
        conn.execute("UPDATE products SET is_active = 0 WHERE id = ?", (product_id,))
        conn.commit()
        return {"deleted": True, "id": product_id}


@app.get("/stock/movements")
def list_stock_movements(product_id: Optional[int] = Query(default=None)) -> List[Dict[str, Any]]:
    init_db()
    with get_conn() as conn:
        if product_id is not None:
            rows = conn.execute(
                "SELECT * FROM stock_movements WHERE product_id = ? ORDER BY id DESC",
                (product_id,),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM stock_movements ORDER BY id DESC").fetchall()
        return [dict(r) for r in rows]


@app.post("/stock/movements", status_code=201)
def create_stock_movement(payload: StockMovementCreate) -> Dict[str, Any]:
    init_db()
    mtype = payload.movement_type.strip().upper()
    if mtype not in {"IN", "OUT", "ADJUST"}:
        raise HTTPException(status_code=400, detail="movement_type must be IN, OUT, or ADJUST")

    with get_conn() as conn:
        prod = conn.execute("SELECT * FROM products WHERE id = ?", (payload.product_id,)).fetchone()
        if not prod:
            raise HTTPException(status_code=404, detail="Product not found")

        current_stock = float(prod["stock_qty"] or 0.0)
        if mtype == "IN":
            delta = abs(float(payload.quantity))
            new_stock = current_stock + delta
        elif mtype == "OUT":
            delta = -abs(float(payload.quantity))
            new_stock = current_stock + delta
            if new_stock < 0:
                raise HTTPException(status_code=400, detail="Insufficient stock")
        else:
            new_stock = float(payload.quantity)
            delta = new_stock - current_stock

        conn.execute(
            "UPDATE products SET stock_qty = ? WHERE id = ?",
            (new_stock, payload.product_id),
        )
        record_stock_movement(
            conn=conn,
            product_id=payload.product_id,
            product_name=prod["name"],
            movement_type=mtype,
            quantity_delta=delta,
            balance_after=new_stock,
            reference=payload.reference,
            note=payload.note,
        )
        conn.commit()

        movement = conn.execute(
            "SELECT * FROM stock_movements ORDER BY id DESC LIMIT 1"
        ).fetchone()
        return dict(movement)


@app.get("/sales")
def list_sales() -> List[Dict[str, Any]]:
    init_db()
    with get_conn() as conn:
        sales_rows = conn.execute("SELECT * FROM sales ORDER BY id DESC").fetchall()
        result: List[Dict[str, Any]] = []
        for s in sales_rows:
            sale_dict = dict(s)
            items = conn.execute(
                "SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id ASC",
                (s["id"],),
            ).fetchall()
            sale_dict["items"] = [dict(i) for i in items]
            result.append(sale_dict)
        return result


@app.post("/sales", status_code=201)
def create_sale(payload: SaleCreate) -> Dict[str, Any]:
    init_db()
    with get_conn() as conn:
        subtotal = 0.0
        prepared_items = []

        for item in payload.items:
            prod = conn.execute(
                "SELECT * FROM products WHERE id = ?",
                (item.product_id,),
            ).fetchone()
            if not prod:
                raise HTTPException(
                    status_code=404,
                    detail=f"Product {item.product_id} not found",
                )

            current_stock = float(prod["stock_qty"] or 0.0)
            qty = float(item.quantity)
            if current_stock < qty:
                raise HTTPException(
                    status_code=400,
                    detail=f"Insufficient stock for {prod['name']}",
                )

            unit_price = (
                float(item.unit_price)
                if item.unit_price is not None
                else float(prod["sale_price"] or 0.0)
            )
            line_total = round(qty * unit_price, 2)
            subtotal = round(subtotal + line_total, 2)
            new_stock = round(current_stock - qty, 4)

            prepared_items.append(
                {
                    "product_id": prod["id"],
                    "product_name": prod["name"],
                    "quantity": qty,
                    "unit_price": unit_price,
                    "line_total": line_total,
                    "new_stock": new_stock,
                }
            )

        discount = max(0.0, float(payload.discount or 0.0))
        total_amount = round(max(0.0, subtotal - discount), 2)
        invoice_no = f"INV-{uuid.uuid4().hex[:8].upper()}"

        cur = conn.execute(
            """
            INSERT INTO sales (
                invoice_no, customer_name, customer_phone, payment_method,
                subtotal, discount, total_amount, notes
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                invoice_no,
                payload.customer_name.strip() or "Walk-in Customer",
                payload.customer_phone.strip(),
                payload.payment_method.strip() or "Cash",
                subtotal,
                discount,
                total_amount,
                payload.notes.strip(),
            ),
        )
        sale_id = cur.lastrowid

        for p_item in prepared_items:
            conn.execute(
                """
                INSERT INTO sale_items (
                    sale_id, product_id, product_name, quantity, unit_price, line_total
                )
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    sale_id,
                    p_item["product_id"],
                    p_item["product_name"],
                    p_item["quantity"],
                    p_item["unit_price"],
                    p_item["line_total"],
                ),
            )
            conn.execute(
                "UPDATE products SET stock_qty = ? WHERE id = ?",
                (p_item["new_stock"], p_item["product_id"]),
            )
            record_stock_movement(
                conn=conn,
                product_id=p_item["product_id"],
                product_name=p_item["product_name"],
                movement_type="SALE",
                quantity_delta=-p_item["quantity"],
                balance_after=p_item["new_stock"],
                reference=invoice_no,
                note=f"Sold to {payload.customer_name}",
            )

        conn.commit()
        sale_row = conn.execute("SELECT * FROM sales WHERE id = ?", (sale_id,)).fetchone()
        items_rows = conn.execute(
            "SELECT * FROM sale_items WHERE sale_id = ?",
            (sale_id,),
        ).fetchall()
        result = dict(sale_row)
        result["items"] = [dict(i) for i in items_rows]
        return result


@app.post("/upload")
async def upload_file(file: UploadFile = File(...)) -> Dict[str, Any]:
    init_db()
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in {".png", ".jpg", ".jpeg", ".webp", ".gif"}:
        ext = ".jpg"
    filename = f"{uuid.uuid4().hex}{ext}"
    filepath = os.path.join(UPLOAD_DIR, filename)

    content = await file.read()
    with open(filepath, "wb") as f:
        f.write(content)

    return {
        "filename": filename,
        "url": f"/uploads/{filename}",
    }