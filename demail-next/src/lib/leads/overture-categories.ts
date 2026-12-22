// Our business types as Overture taxonomy labels. A label matches itself and everything below it in the hierarchy.
const categories: Record<string, string[]> = {
  shops: ["shopping"],
  "shop=bakery": ["bakery"],
  restaurants: ["food_and_drink"],
  offices: ["corporate_or_business_office", "professional_service", "legal_service", "financial_service"],
  craft: ["carpenter", "electrician", "plumbing", "hvac_service", "painting", "tiling", "plasterer", "masonry_concrete", "masonry_contractor", "ceiling_and_roofing_repair_and_service", "key_and_locksmith", "handyman", "sewing_and_alterations", "shoe_repair", "clock_repair_service", "furniture_repair", "furniture_reupholstery"],
  healthcare: ["health_care"],
  hotels: ["lodging"],
  beauty: ["beauty_salon", "hair_salon", "barber"],
  automotive: ["automotive_service", "auto_dealer", "motorcycle_service", "motorcycle_dealer", "vehicle_parts_store"],
  plumbers: ["plumbing", "hvac_service", "water_heater_installation_repair"],
  electricians: ["electrician"],
  builders: ["contractor", "building_or_construction_service", "builder", "carpenter", "ceiling_and_roofing_repair_and_service", "painting", "tiling", "plasterer", "masonry_concrete", "drywall_service", "insulation_installation", "bathroom_remodeling", "kitchen_remodeling", "windows_installation"],
  dentists: ["dental_clinic"],
  vets: ["veterinary_care"],
  lawyers: ["attorney_or_law_firm", "notary_public"],
  accountants: ["accountant", "tax_service"],
  realestate: ["real_estate_agent", "commercial_real_estate", "property_management"],
  it: ["information_technology_company", "it_service_and_computer_repair", "software_development"],
  gyms: ["gym", "fitness_studio", "fitness_trainer"],
};

export function overtureCategories(category: string): string[] | undefined {
  const key = category.trim().toLowerCase();
  return Object.hasOwn(categories, key) ? categories[key] : undefined;
}
