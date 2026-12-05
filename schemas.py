from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field


class RoleResponse(BaseModel):
    id: int
    name: str
    description: Optional[str] = None

    class Config:
        from_attributes = True


class UserCreate(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=150)
    phone: Optional[str] = Field(default=None, max_length=40)
    password: str = Field(..., min_length=6, max_length=128)
    role_name: str = Field(default="Salesman")


class UserResponse(BaseModel):
    id: int
    full_name: str
    email: str
    phone: Optional[str] = None
    is_active: bool
    role: RoleResponse
    created_at: datetime

    class Config:
        from_attributes = True


class ProductCreate(BaseModel):
    sku: str = Field(..., min_length=2, max_length=80)
    name: str = Field(..., min_length=2, max_length=160)
    description: Optional[str] = None
    category_id: Optional[int] = None
    purchase_price: float = Field(..., ge=0)
    selling_price: float = Field(..., ge=0)
    opening_stock: int = Field(default=0, ge=0)
    low_stock_threshold: int = Field(default=5, ge=0)


class ProductResponse(BaseModel):
    id: int
    sku: str
    name: str
    description: Optional[str] = None
    category_id: Optional[int] = None
    purchase_price: float
    selling_price: float
    stock_quantity: int
    low_stock_threshold: int
    is_active: bool
    created_at: datetime

    class Config:
        from_attributes = True