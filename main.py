from pathlib import Path
from uuid import uuid4

from fastapi import Body, Depends, FastAPI, File, Form, HTTPException, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from database import Base, SessionLocal, engine, get_db
import models
import schemas
from security import hash_password

UPLOAD_DIR = Path("uploads")
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="SHOP UAE API", version="0.2.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "*",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")


class StockAdjustRequest(BaseModel):
    product_id: int
    user_id: int | None = None
    quantity_change: int = Field(..., ne=0)
    movement_type: str = Field(default="manual_adjustment")
    note: str | None = None


class SaleItemInput(BaseModel):
    product_id: int
    quantity: int = Field(..., gt=0)


class SaleCreateRequest(BaseModel):
    invoice_number: str = Field(..., min_length=2, max_length=60)
    salesman_id: int
    customer_name: str | None = None
    payment_method: str = Field(default="cash")
    discount: float = Field(default=0.0, ge=0)
    items: list[SaleItemInput] = Field(..., min_length=1)


def seed_default_roles(db: Session) -> None:
    default_roles = [
        {"name": "Admin", "description": "Full system control, user management, and reports"},
        {"name": "Salesman", "description": "Product view, sales entry, stock check, and image upload"},
        {"name": "Helper", "description": "Product entry, stock update, and image upload"},
    ]
    for role_data in default_roles:
        existing = db.query(models.Role).filter(models.Role.name == role_data["name"]).first()
        if not existing:
            db.add(models.Role(**role_data))
    db.commit()


@app.on_event("startup")
def on_startup():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_default_roles(db)
    finally:
        db.close()


@app.get("/")
def root():
    return {"app": "SHOP UAE", "status": "running"}


@app.get("/roles", response_model=list[schemas.RoleResponse])
def list_roles(db: Session = Depends(get_db)):
    return db.query(models.Role).order_by(models.Role.id.asc()).all()


@app.post("/users", response_model=schemas.UserResponse, status_code=status.HTTP_201_CREATED)
def create_user(payload: schemas.UserCreate, db: Session = Depends(get_db)):
    existing_email = db.query(models.User).filter(models.User.email == payload.email.lower()).first()
    if existing_email:
        raise HTTPException(status_code=400, detail="Email already registered")

    role = db.query(models.Role).filter(models.Role.name == payload.role_name).first()
    if not role:
        raise HTTPException(status_code=400, detail="Invalid role_name. Use Admin, Salesman, or Helper")

    new_user = models.User(
        full_name=payload.full_name,
        email=payload.email.lower(),
        phone=payload.phone,
        password_hash=hash_password(payload.password),
        role_id=role.id,
        is_active=True,
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    db.add(
        models.AuditLog(
            user_id=new_user.id,
            action="USER_CREATED",
            entity_type="user",
            entity_id=str(new_user.id),
            details=f"Created user {new_user.email} with role {role.name}",
        )
    )
    db.commit()
    return new_user


@app.get("/users", response_model=list[schemas.UserResponse])
def list_users(db: Session = Depends(get_db)):
    return db.query(models.User).order_by(models.User.id.asc()).all()


@app.post("/products", response_model=schemas.ProductResponse, status_code=status.HTTP_201_CREATED)
def create_product(payload: schemas.ProductCreate, db: Session = Depends(get_db)):
    existing_sku = db.query(models.Product).filter(models.Product.sku == payload.sku.strip()).first()
    if existing_sku:
        raise HTTPException(status_code=400, detail="SKU already exists")

    product = models.Product(
        sku=payload.sku.strip(),
        name=payload.name,
        description=payload.description,
        category_id=payload.category_id,
        purchase_price=payload.purchase_price,
        selling_price=payload.selling_price,
        stock_quantity=payload.opening_stock,
        low_stock_threshold=payload.low_stock_threshold,
        is_active=True,
    )
    db.add(product)
    db.commit()
    db.refresh(product)

    if payload.opening_stock > 0:
        db.add(
            models.StockMovement(
                product_id=product.id,
                movement_type="opening_stock",
                quantity_change=payload.opening_stock,
                balance_after=product.stock_quantity,
                note="Opening stock on product creation",
            )
        )
        db.commit()

    return product


@app.get("/products", response_model=list[schemas.ProductResponse])
def list_products(db: Session = Depends(get_db)):
    return (
        db.query(models.Product)
        .filter(models.Product.is_active == True)
        .order_by(models.Product.id.desc())
        .all()
    )


@app.patch("/products/{product_id}", response_model=schemas.ProductResponse)
def update_product(
    product_id: int,
    name: str | None = Body(default=None),
    sku: str | None = Body(default=None),
    description: str | None = Body(default=None),
    selling_price: float | None = Body(default=None),
    purchase_price: float | None = Body(default=None),
    low_stock_threshold: int | None = Body(default=None),
    db: Session = Depends(get_db),
):
    product = db.query(models.Product).filter(models.Product.id == product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    if sku is not None and sku.strip():
        clean_sku = sku.strip()
        duplicate_sku = (
            db.query(models.Product)
            .filter(models.Product.sku == clean_sku, models.Product.id != product_id)
            .first()
        )
        if duplicate_sku:
            raise HTTPException(status_code=400, detail="SKU already exists")
        product.sku = clean_sku

    if name is not None:
        product.name = name
    if description is not None:
        product.description = description
    if selling_price is not None:
        product.selling_price = selling_price
    if purchase_price is not None:
        product.purchase_price = purchase_price
    if low_stock_threshold is not None:
        product.low_stock_threshold = low_stock_threshold

    db.commit()
    db.refresh(product)
    return product


@app.delete("/products/{product_id}")
def delete_product(product_id: int, db: Session = Depends(get_db)):
    product = db.query(models.Product).filter(models.Product.id == product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    product.is_active = False
    db.commit()
    return {"deleted": True, "product_id": product_id}


@app.post("/products/{product_id}/images", status_code=status.HTTP_201_CREATED)
async def upload_product_image(
    product_id: int,
    file: UploadFile = File(...),
    uploaded_by: int | None = Form(default=None),
    is_primary: bool = Form(default=False),
    db: Session = Depends(get_db),
):
    product = db.query(models.Product).filter(models.Product.id == product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    if uploaded_by is not None:
        user = db.query(models.User).filter(models.User.id == uploaded_by).first()
        if not user:
            raise HTTPException(status_code=404, detail="Uploader user not found")

    ext = Path(file.filename or "image.jpg").suffix.lower() or ".jpg"
    unique_name = f"{uuid4().hex}{ext}"
    file_path = UPLOAD_DIR / unique_name
    content = await file.read()
    file_path.write_bytes(content)

    image_record = models.ProductImage(
        product_id=product.id,
        uploaded_by=uploaded_by,
        image_url=f"/uploads/{unique_name}",
        storage_path=str(file_path),
        file_size_bytes=len(content),
        is_primary=is_primary,
    )
    db.add(image_record)
    db.commit()
    db.refresh(image_record)

    return {
        "id": image_record.id,
        "product_id": image_record.product_id,
        "uploaded_by": image_record.uploaded_by,
        "image_url": image_record.image_url,
        "is_primary": image_record.is_primary,
    }


@app.post("/stock/adjust")
def adjust_stock(payload: StockAdjustRequest, db: Session = Depends(get_db)):
    product = db.query(models.Product).filter(models.Product.id == payload.product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    new_stock = product.stock_quantity + payload.quantity_change
    if new_stock < 0:
        raise HTTPException(status_code=400, detail="Insufficient stock quantity")

    product.stock_quantity = new_stock
    movement = models.StockMovement(
        product_id=product.id,
        created_by=payload.user_id,
        movement_type=payload.movement_type,
        quantity_change=payload.quantity_change,
        balance_after=new_stock,
        note=payload.note,
    )
    db.add(movement)
    db.commit()
    db.refresh(movement)

    return {
        "movement_id": movement.id,
        "product_id": product.id,
        "created_by": payload.user_id,
        "quantity_change": payload.quantity_change,
        "new_stock_quantity": new_stock,
        "movement_type": payload.movement_type,
    }


@app.get("/stock/movements")
def list_stock_movements(db: Session = Depends(get_db)):
    rows = db.query(models.StockMovement).order_by(models.StockMovement.id.desc()).all()
    return [
        {
            "id": r.id,
            "product_id": r.product_id,
            "created_by": r.created_by,
            "movement_type": r.movement_type,
            "quantity_change": r.quantity_change,
            "balance_after": r.balance_after,
            "note": r.note,
            "created_at": r.created_at,
        }
        for r in rows
    ]


@app.post("/sales", status_code=status.HTTP_201_CREATED)
def create_sale(payload: SaleCreateRequest, db: Session = Depends(get_db)):
    salesman = db.query(models.User).filter(models.User.id == payload.salesman_id).first()
    if not salesman:
        raise HTTPException(status_code=404, detail="Salesman not found")

    existing_invoice = db.query(models.Sale).filter(models.Sale.invoice_number == payload.invoice_number).first()
    if existing_invoice:
        raise HTTPException(status_code=400, detail="Invoice number already exists")

    subtotal = 0.0
    prepared_items: list[tuple[models.Product, int, float, float]] = []

    for item in payload.items:
        product = db.query(models.Product).filter(models.Product.id == item.product_id).first()
        if not product or not product.is_active:
            raise HTTPException(status_code=404, detail=f"Product {item.product_id} not found")
        if product.stock_quantity < item.quantity:
            raise HTTPException(status_code=400, detail=f"Not enough stock for {product.name}")

        line_total = float(product.selling_price) * item.quantity
        subtotal += line_total
        prepared_items.append((product, item.quantity, float(product.selling_price), line_total))

    total_amount = max(0.0, subtotal - payload.discount)

    sale = models.Sale(
        invoice_number=payload.invoice_number,
        salesman_id=salesman.id,
        customer_name=payload.customer_name,
        payment_method=payload.payment_method,
        subtotal=subtotal,
        discount=payload.discount,
        total_amount=total_amount,
    )
    db.add(sale)
    db.flush()

    for product, qty, unit_price, line_total in prepared_items:
        product.stock_quantity -= qty
        db.add(
            models.SaleItem(
                sale_id=sale.id,
                product_id=product.id,
                quantity=qty,
                unit_price=unit_price,
                line_total=line_total,
            )
        )
        db.add(
            models.StockMovement(
                product_id=product.id,
                created_by=salesman.id,
                movement_type="sale",
                quantity_change=-qty,
                balance_after=product.stock_quantity,
                note=f"Sold via invoice {payload.invoice_number}",
            )
        )

    db.commit()
    db.refresh(sale)

    return {
        "sale_id": sale.id,
        "invoice_number": sale.invoice_number,
        "salesman_id": sale.salesman_id,
        "subtotal": sale.subtotal,
        "discount": sale.discount,
        "total_amount": sale.total_amount,
    }


@app.get("/sales")
def list_sales(db: Session = Depends(get_db)):
    sales = db.query(models.Sale).order_by(models.Sale.id.desc()).all()
    return [
        {
            "id": s.id,
            "invoice_number": s.invoice_number,
            "salesman_id": s.salesman_id,
            "customer_name": s.customer_name,
            "payment_method": s.payment_method,
            "total_amount": s.total_amount,
            "created_at": s.created_at,
        }
        for s in sales
    ]