import { createHash } from 'node:crypto';

type Value = string | number | null;
export interface SeedRow {
  table: string;
  values: Record<string, Value>;
}

function id(kind: string, index: number): string {
  const hash = createHash('sha256').update(`formuvanta:nutricraft:v1:${kind}:${index}`).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

function versionId(ingredient: number, version: number): string {
  return id('version', ingredient * 10 + version);
}

const supplierNames = [
  'Cedar Vale Food Ingredients', 'Northfield Grain Co.', 'Golden Meadow Dairy',
  'Willow Creek Ingredients', 'Silver Grove Foods', 'Harvest Ridge Supply',
  'Orchard Lane Ingredients', 'Clearwater Food Oils',
];
const recipeNames = [
  'Chocolate Blend Bar', 'Dark Chocolate Bites', 'Rice Flour Crisps',
  'Cane Sugar Syrup', 'Sunflower Oil Dressing', 'Cocoa Brownie',
  'Vanilla Custard', 'Almond Meal Cookies', 'Coconut Macaroons',
  'Honey Bites', 'Cinnamon Spice Blend', 'Raisin Fruit Bites',
  'Pumpkin Seed Crunch', 'Quinoa Crisps', 'Corn Tortilla',
];
const productNames = [
  'Chocolate Blend Snack Bar', 'Dark Chocolate Bites', 'Rice Flour Crisps',
  'Cane Sugar Syrup', 'Sunflower Oil Dressing', 'Cocoa Brownie Bites',
  'Vanilla Custard Cups', 'Almond Meal Cookies', 'Coconut Macaroons',
  'Honey Bites', 'Cinnamon Spice Blend', 'Raisin Fruit Bites',
  'Pumpkin Seed Crunch', 'Quinoa Crisps', 'Corn Tortillas',
  'Chocolate Blend Mini Bars', 'Dark Chocolate Sharing Bites', 'Rice Flour Snack Crisps',
  'Cane Sugar Syrup Bottle', 'Sunflower Oil Dressing Sachets',
];
const facilityNames = [
  'NutriCraft Cedar Falls Plant', 'NutriCraft Meadowbrook Kitchen', 'NutriCraft Riverbend Facility',
];

export function legacyNutricraftNames(): { table: 'suppliers' | 'recipes' | 'products' | 'facilities'; id: string; oldName: string; newName: string }[] {
  const groups = [
    { table: 'suppliers' as const, kind: 'supplier', label: 'Supplier', names: supplierNames },
    { table: 'recipes' as const, kind: 'recipe', label: 'Recipe', names: recipeNames },
    { table: 'products' as const, kind: 'product', label: 'Product', names: productNames },
    { table: 'facilities' as const, kind: 'facility', label: 'Facility', names: facilityNames },
  ];
  return groups.flatMap(({ table, kind, label, names }) => names.map((newName, i) => ({
    table, id: id(kind, i), oldName: `NutriCraft Demo ${label} ${i + 1}`, newName,
  })));
}

export function nutricraftSeed(): SeedRow[] {
  const rows: SeedRow[] = [];
  const add = (table: string, values: Record<string, Value>) => rows.push({ table, values });
  const ingredientNames = [
    'Dark Chocolate', 'Peanut Flour', 'Milk Powder', 'Rolled Oats', 'Chocolate Blend',
    'Rice Flour', 'Cane Sugar', 'Sunflower Oil', 'Cocoa Powder', 'Vanilla Extract',
    'Almond Meal', 'Coconut Flakes', 'Honey', 'Cinnamon', 'Raisins',
    'Pumpkin Seeds', 'Quinoa', 'Corn Flour', 'Chia Seeds', 'Apple Pieces',
    'Maple Syrup', 'Brown Rice', 'Dates', 'Sea Salt', 'Oat Fibre',
    'Tapioca Starch', 'Dried Cranberries', 'Puffed Rice', 'Cocoa Butter', 'Barley Malt',
  ];
  const allergens = ['SOY', 'PEANUT', 'MILK', 'WHEAT', 'EGG', 'TREE_NUT', 'SESAME', 'FISH', 'SHELLFISH'];

  for (let i = 0; i < supplierNames.length; i++) {
    add('suppliers', {
      id: id('supplier', i), name: supplierNames[i],
      reference: `NC-DEMO-SUP-${i + 1}`, status: 'ACTIVE',
    });
  }
  for (let i = 0; i < ingredientNames.length; i++) {
    add('ingredients', {
      id: id('ingredient', i), supplier_id: id('supplier', i % 8),
      name: ingredientNames[i], category: 'SYNTHETIC',
      supplier_reference: `NC-DEMO-ING-${i + 1}`,
    });
    for (let version = 1; version <= (i < 10 ? 2 : 1); version++) {
      add('ingredient_versions', {
        id: versionId(i, version), ingredient_id: id('ingredient', i),
        version_number: version, effective_date: version === 1 ? '2025-01-01' : '2025-06-01',
        formulation_text: `Synthetic ${ingredientNames[i]} specification v${version}`,
        verification_status: i === 2 && version === 2 ? 'UNVERIFIED' : 'DECLARED',
      });
      add('evidence_documents', {
        id: id('evidence', i * 10 + version), ingredient_version_id: versionId(i, version),
        assessment_id: null, reference: `NC-DEMO-SPEC-${i + 1}-V${version}`,
        evidence_status: i === 2 && version === 2 ? 'UNVERIFIED' : 'DECLARED',
        source_text: `Synthetic specification for ${ingredientNames[i]}, version ${version}.`,
      });
    }
  }
  allergens.forEach((code, i) => add('allergens', { id: id('allergen', i), code, name: code.replace('_', ' ') }));

  const declaration = (ingredient: number, version: number, allergen: number, type: string, status = 'DECLARED') => {
    add('version_allergens', {
      id: id('declaration', ingredient * 100 + version * 10 + allergen),
      ingredient_version_id: versionId(ingredient, version), allergen_id: id('allergen', allergen),
      declaration_type: type, evidence_status: status,
    });
  };
  declaration(0, 2, 0, 'CONTAINS');
  declaration(1, 1, 1, 'CONTAINS');
  declaration(1, 2, 1, 'CONTAINS');
  declaration(2, 1, 2, 'CONTAINS');
  declaration(3, 1, 3, 'MAY_CONTAIN', 'UNKNOWN');
  declaration(3, 2, 3, 'MAY_CONTAIN', 'UNKNOWN');
  declaration(3, 2, 1, 'CROSS_CONTACT');

  for (let version = 1; version <= 2; version++) {
    add('ingredient_components', {
      id: id('component', version), parent_version_id: versionId(4, version),
      component_ingredient_id: id('ingredient', 0), component_version_id: versionId(0, version),
    });
  }
  for (let i = 0; i < recipeNames.length; i++) {
    const ingredient = i === 0 ? 4 : i === 1 ? 0 : i + 3;
    add('recipes', { id: id('recipe', i), name: recipeNames[i], status: 'ACTIVE' });
    add('recipe_ingredients', {
      id: id('recipe-ingredient', i), recipe_id: id('recipe', i),
      ingredient_version_id: versionId(ingredient, 1),
    });
  }
  for (let i = 0; i < productNames.length; i++) {
    add('products', {
      id: id('product', i), name: productNames[i],
      sku: `NC-DEMO-SKU-${i + 1}`, status: 'ACTIVE',
    });
    add('product_recipes', {
      id: id('product-recipe', i), product_id: id('product', i), recipe_id: id('recipe', i % 15),
    });
    add('product_labels', {
      id: id('label', i), product_id: id('product', i), version_number: 1,
      effective_date: '2025-01-01', label_text: 'Synthetic demonstration label.',
    });
    if (i === 2) {
      add('label_allergens', {
        id: id('label-allergen', i), product_label_id: id('label', i),
        allergen_id: id('allergen', 2), declaration_type: 'CONTAINS',
      });
    }
  }
  for (let i = 0; i < facilityNames.length; i++) {
    add('facilities', {
      id: id('facility', i), name: facilityNames[i], reference: `NC-DEMO-FAC-${i + 1}`,
    });
  }
  for (let i = 0; i < 30; i++) {
    const product = i % 20;
    const recipe = product % 15;
    const ingredient = recipe === 0 ? 4 : recipe === 1 ? 0 : recipe + 3;
    add('production_lots', {
      id: id('lot', i), facility_id: id('facility', i % 3), product_id: id('product', product),
      lot_code: `NC-DEMO-LOT-${i + 1}`, produced_on: '2025-03-01', status: 'RECORDED',
    });
    add('lot_consumptions', {
      id: id('consumption', i), production_lot_id: id('lot', i),
      ingredient_version_id: versionId(ingredient, 1), supplier_lot_code: `NC-DEMO-SLOT-${i + 1}`,
    });
    if (ingredient === 4) {
      add('lot_consumptions', {
        id: id('nested-consumption', i), production_lot_id: id('lot', i),
        ingredient_version_id: versionId(0, 1), supplier_lot_code: `NC-DEMO-CHOC-${i + 1}`,
      });
    }
  }
  for (let i = 0; i < 15; i++) {
    add('shipments', {
      id: id('shipment', i), reference: `NC-DEMO-SHIP-${i + 1}`,
      shipped_on: '2025-04-01', status: 'SHIPPED',
    });
    for (let j = 0; j < 2; j++) {
      add('shipment_lots', {
        id: id('shipment-lot', i * 2 + j), shipment_id: id('shipment', i),
        production_lot_id: id('lot', i * 2 + j),
      });
    }
  }
  for (let i = 0; i < 5; i++) {
    add('change_events', {
      id: id('change', i), ingredient_id: id('ingredient', i),
      previous_version_id: versionId(i, 1), proposed_version_id: versionId(i, 2),
      status: 'PROPOSED', idempotency_key: `nutricraft-demo-change-${i + 1}`,
    });
  }
  return rows;
}
