import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261226170812 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`drop index if exists "IDX_order_shipping_method_adjustment_version_shipping_method";`);

    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_order_shipping_method_adjustment_version_method_promotion" ON "order_shipping_method_adjustment" ("version", "shipping_method_id", "promotion_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_order_shipping_method_adjustment_version_method_promotion";`);

    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_order_shipping_method_adjustment_version_shipping_method" ON "order_shipping_method_adjustment" ("version", "shipping_method_id") WHERE deleted_at IS NULL;`);
  }

}
