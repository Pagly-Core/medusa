import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261226170812 extends Migration {

  override async up(): Promise<void> {
    // Create first: a drop's lock blocks reads until the migration commits.
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_order_shipping_method_adjustment_version_method_promotion" ON "order_shipping_method_adjustment" ("version", "shipping_method_id", "promotion_id") WHERE deleted_at IS NULL;`);

    this.addSql(`drop index if exists "IDX_order_shipping_method_adjustment_version_shipping_method";`);
  }

  override async down(): Promise<void> {
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_order_shipping_method_adjustment_version_shipping_method" ON "order_shipping_method_adjustment" ("version", "shipping_method_id") WHERE deleted_at IS NULL;`);

    this.addSql(`drop index if exists "IDX_order_shipping_method_adjustment_version_method_promotion";`);
  }

}
