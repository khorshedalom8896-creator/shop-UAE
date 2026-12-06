import os
from pathlib import Path
from typing import Any, Dict, List, Optional
from uuid import uuid4

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

BASE_DIR = Path(__file__).resolve().parent
UPLOAD_DIR = BASE_DIR / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="Shop UAE API", version="1.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://shop-uae-khorshed-8896.netlify.app",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://192.168.1.32:5173",
        "*",
    ],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")

PRODUCTS_DB: List[Dict[str, Any]] = []
SALES_DB: List[Dict[str, Any]] = []
STOCK_MOVEMENTS_DB: List[Dict[str, Any]] = []
NEXT_PRODUCT_ID = 1
NEXT_MOVEMENT_ID = 1


def record_movement(
    product_id: int,
    product_name: str,
    movement_type: str,
    quantity_change: int,
    balance_after: int,
    helper_name: Optional[str] = None,
    note: Optional[str] = None,
) -> Dict[str, Any]:
    global NEXT_MOVEMENT_ID
    entry = {
        "id": NEXT_MOVEMENT_ID,
        "product_id": product_id,
        "product_name": product_name,
        "movement_type": movement_type,
        "quantity_change": quantity_change,
        "balance_after": balance_after,
        "helper_name": helper_name or "Helper",
        "note": note or "",
    }
    NEXT_MOVEMENT_ID += 1
    STOCK_MOVEMENTS_DB.insert(0, entry)
    return entry


def _to_float(v: Any, default: float = 0.0) -> float:
    if v is None or v == "":
        return default
    try:
        val = float(v)
        return val if val >= 0 else default
    except (ValueError, TypeError):
        return default


def _to_int(v: Any, default: Optional[int] = None) -> Optional[int]:
    if v is None or v == "":
        return default
    try:
        val = int(float(v))
        return val if val >= 0 else (default if default is not None else 0)
    except (ValueError, TypeError):
        return default


class ProductCreate(BaseModel):
    name: str = Field(..., min_length=1)
    price: Any = 0
    selling_price: Any = None
    purchase_price: Any = 0
    stock: Any = None
    opening_stock: Any = None
    sku: Optional[str] = None
    category: Optional[str] = None
    description: Optional[str] = None
    image_url: Optional[str] = None
    helper_name: Optional[str] = "Helper"

    @field_validator("price", "purchase_price", mode="before")
    @classmethod
    def parse_required_floats(cls, v: Any) -> float:
        return _to_float(v, 0.0)

    @field_validator("selling_price", mode="before")
    @classmethod
    def parse_optional_float(cls, v: Any) -> Optional[float]:
        if v is None or v == "":
            return None
        return _to_float(v, 0.0)

    @field_validator("stock", "opening_stock", mode="before")
    @classmethod
    def parse_optional_ints(cls, v: Any) -> Optional[int]:
        return _to_int(v, None)


class ProductUpdate(BaseModel):
    name: Optional[str] = None
    price: Any = None
    selling_price: Any = None
    purchase_price: Any = None
    stock: Any = None
    sku: Optional[str] = None
    category: Optional[str] = None
    description: Optional[str] = None
    image_url: Optional[str] = None

    @field_validator("price", "selling_price", "purchase_price", mode="before")
    @classmethod
    def parse_update_floats(cls, v: Any) -> Optional[float]:
        if v is None or v == "":
            return None
        return _to_float(v, 0.0)

    @field_validator("stock", mode="before")
    @classmethod
    def parse_update_int(cls, v: Any) -> Optional[int]:
        return _to_int(v, None)


class SaleItem(BaseModel):
    product_id: Any
    quantity: int = Field(default=1, ge=1)


class SaleCreate(BaseModel):
    invoice_number: Optional[str] = None
    customer_name: Optional[str] = None
    payment_method: Optional[str] = "cash"
    items: List[SaleItem] = Field(default_factory=list)
    total: Optional[float] = Field(default=None, ge=0)
    helper_name: Optional[str] = "Helper"


class StockAdjustRequest(BaseModel):
    product_id: int
    quantity_change: int
    movement_type: Optional[str] = "helper_in"
    helper_name: Optional[str] = "Helper"
    note: Optional[str] = ""


@app.get("/")
def root() -> Dict[str, Any]:
    return {"status": "ok", "message": "Shop UAE backend is running"}


@app.get("/health")
def health() -> Dict[str, Any]:
    return {"status": "ok"}


@app.get("/products")
def list_products() -> List[Dict[str, Any]]:
    return PRODUCTS_DB


@app.post("/products", status_code=201)
def create_product(payload: ProductCreate) -> Dict[str, Any]:
    global NEXT_PRODUCT_ID
    final_stock = (
        payload.stock
        if payload.stock is not None
        else (payload.opening_stock if payload.opening_stock is not None else 0)
    )
    final_price = (
        payload.selling_price
        if payload.selling_price is not None
        else payload.price
    )
    item = {
        "id": NEXT_PRODUCT_ID,
        "name": payload.name.strip(),
        "price": final_price,
        "selling_price": final_price,
        "purchase_price": payload.purchase_price or 0,
        "stock": final_stock,
        "stock_quantity": final_stock,
        "received_qty": final_stock,
        "sold_qty": 0,
        "sku": payload.sku or f"SKU-{NEXT_PRODUCT_ID:03d}",
        "category": payload.category or "",
        "description": payload.description or "",
        "image_url": payload.image_url,
    }
    NEXT_PRODUCT_ID += 1
    PRODUCTS_DB.insert(0, item)

    if final_stock > 0:
        record_movement(
            product_id=item["id"],
            product_name=item["name"],
            movement_type="opening_stock",
            quantity_change=final_stock,
            balance_after=final_stock,
            helper_name=payload.helper_name,
            note="Initial / Opening stock",
        )
    return item


@app.patch("/products/{product_id}")
@app.put("/products/{product_id}")
def update_product(product_id: int, payload: ProductUpdate) -> Dict[str, Any]:
    for item in PRODUCTS_DB:
        if int(item["id"]) == int(product_id):
            old_stock = int(item["stock"])
            if payload.name is not None and payload.name.strip():
                item["name"] = payload.name.strip()
            if payload.selling_price is not None:
                item["selling_price"] = payload.selling_price
                item["price"] = payload.selling_price
            elif payload.price is not None:
                item["price"] = payload.price
                item["selling_price"] = payload.price
            if payload.purchase_price is not None:
                item["purchase_price"] = payload.purchase_price
            if payload.sku is not None:
                item["sku"] = payload.sku
            if payload.category is not None:
                item["category"] = payload.category
            if payload.description is not None:
                item["description"] = payload.description
            if payload.image_url is not None:
                item["image_url"] = payload.image_url

            if payload.stock is not None and int(payload.stock) != old_stock:
                diff = int(payload.stock) - old_stock
                item["stock"] = int(payload.stock)
                item["stock_quantity"] = int(payload.stock)
                if diff > 0:
                    item["received_qty"] = int(item.get("received_qty", 0)) + diff
                record_movement(
                    product_id=item["id"],
                    product_name=item["name"],
                    movement_type="edit_stock",
                    quantity_change=diff,
                    balance_after=int(item["stock"]),
                    helper_name="Admin / Edit",
                    note="Edited product stock",
                )
            return item
    raise HTTPException(status_code=404, detail="Product not found")


@app.delete("/products/{product_id}")
def delete_product(product_id: int) -> Dict[str, Any]:
    for idx, item in enumerate(PRODUCTS_DB):
        if int(item["id"]) == int(product_id):
            deleted = PRODUCTS_DB.pop(idx)
            return {"status": "deleted", "id": product_id, "name": deleted["name"]}
    raise HTTPException(status_code=404, detail="Product not found")


@app.get("/stock/movements")
def list_stock_movements() -> List[Dict[str, Any]]:
    return STOCK_MOVEMENTS_DB


@app.post("/stock/adjust", status_code=201)
def adjust_stock(payload: StockAdjustRequest) -> Dict[str, Any]:
    for item in PRODUCTS_DB:
        if int(item["id"]) == int(payload.product_id):
            new_stock = int(item["stock"]) + int(payload.quantity_change)
            if new_stock < 0:
                raise HTTPException(status_code=400, detail="Stock cannot be negative")
            item["stock"] = new_stock
            item["stock_quantity"] = new_stock
            if int(payload.quantity_change) > 0:
                item["received_qty"] = int(item.get("received_qty", 0)) + int(
                    payload.quantity_change
                )
            elif int(payload.quantity_change) < 0:
                item["sold_qty"] = int(item.get("sold_qty", 0)) + abs(
                    int(payload.quantity_change)
                )

            movement = record_movement(
                product_id=item["id"],
                product_name=item["name"],
                movement_type=payload.movement_type or "helper_update",
                quantity_change=int(payload.quantity_change),
                balance_after=new_stock,
                helper_name=payload.helper_name or "Helper",
                note=payload.note or "",
            )
            return {
                "product_id": item["id"],
                "product_name": item["name"],
                "new_stock_quantity": new_stock,
                "movement": movement,
            }
    raise HTTPException(status_code=404, detail="Product not found")


@app.get("/sales")
def list_sales() -> List[Dict[str, Any]]:
    return SALES_DB


@app.post("/sales", status_code=201)
def create_sale(payload: SaleCreate) -> Dict[str, Any]:
    computed_total = 0.0
    for row in payload.items:
        qty = int(row.quantity or 1)
        matched = None
        for p in PRODUCTS_DB:
            if str(p["id"]) == str(row.product_id) or str(p.get("sku")) == str(
                row.product_id
            ):
                matched = p
                break
        if matched:
            computed_total += float(matched.get("price", 0)) * qty
            matched["stock"] = max(0, int(matched.get("stock", 0)) - qty)
            matched["stock_quantity"] = matched["stock"]
            matched["sold_qty"] = int(matched.get("sold_qty", 0)) + qty
            record_movement(
                product_id=matched["id"],
                product_name=matched["name"],
                movement_type="sale",
                quantity_change=-qty,
                balance_after=matched["stock"],
                helper_name=payload.helper_name or "Sales",
                note=f"Invoice {payload.invoice_number or 'Sale'}",
            )

    final_total = (
        float(payload.total)
        if payload.total is not None and float(payload.total) > 0
        else computed_total
    )

    sale = {
        "id": str(uuid4()),
        "invoice_number": payload.invoice_number or f"INV-{len(SALES_DB) + 101}",
        "customer_name": payload.customer_name or "Walk-in Customer",
        "payment_method": payload.payment_method or "cash",
        "items": [item.model_dump() for item in payload.items],
        "total": final_total,
        "total_amount": final_total,
    }
    SALES_DB.insert(0, sale)
    return sale


@app.post("/upload")
async def upload_photo(file: UploadFile = File(...)) -> Dict[str, str]:
    ext = os.path.splitext(file.filename or "photo.jpg")[1] or ".jpg"
    filename = f"{uuid4().hex}{ext}"
    file_path = UPLOAD_DIR / filename
    content = await file.read()
    file_path.write_bytes(content)
    return {"filename": filename, "url": f"/uploads/{filename}"}