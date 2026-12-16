# summary

Export GM - User Grid

# description

Writes one JSON file per User Grid to <directory>/usergrids/<developer name>.json.

Select the User Grids with --name, --query or both. Without either, every User Grid is exported.

User Filters and Quick Filter Links are not part of the grid file: export them with "sf gmpkg userfilter export" and "sf gmpkg filterlink export".

# flags.targetOrg.summary

Target org username/alias

# flags.name.summary

',' List of Developer Names of GM - User Grids.

# flags.query.summary

SOQL query returning the Ids of the GM - User Grids to export.

# flags.directory.summary

Export output directory.

# flags.orgApiVersion.summary

Salesforce API Version

# examples

- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -n "Opportunity_All_Grid,Opportunity_Pipeline_Grid"
- <%= config.bin %> <%= command.id %> -o gmpkg-demo --api-version=58.0 -d "/data/export" -q "SELECT Id FROM gmpkg__xUser_Grid__c WHERE gmpkg__Object_Name__c = 'Opportunity'"
