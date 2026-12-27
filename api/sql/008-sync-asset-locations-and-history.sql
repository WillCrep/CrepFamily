SET XACT_ABORT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    IF OBJECT_ID(N'dbo.CF_FinanceAssetLocations', N'U') IS NULL
        EXEC sys.sp_executesql N'
            CREATE TABLE dbo.CF_FinanceAssetLocations (
                AssetLocationId INT IDENTITY(1,1) NOT NULL
                    CONSTRAINT PK_CF_FinanceAssetLocations PRIMARY KEY,
                ClientId UNIQUEIDENTIFIER NOT NULL
                    CONSTRAINT UQ_CF_FinanceAssetLocations_ClientId UNIQUE,
                OwnerUserId INT NOT NULL,
                HouseholdId INT NULL,
                Name NVARCHAR(200) NOT NULL,
                LocationType NVARCHAR(30) NOT NULL
                    CONSTRAINT DF_CF_FinanceAssetLocations_Type DEFAULT N''RESIDENCE'',
                IsActive BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceAssetLocations_IsActive DEFAULT 1,
                IsShared BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceAssetLocations_IsShared DEFAULT 0,
                CreatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceAssetLocations_CreatedAt DEFAULT SYSUTCDATETIME(),
                UpdatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceAssetLocations_UpdatedAt DEFAULT SYSUTCDATETIME(),
                DeletedAt DATETIME2(3) NULL,
                Version ROWVERSION NOT NULL,
                CONSTRAINT FK_CF_FinanceAssetLocations_User
                    FOREIGN KEY (OwnerUserId) REFERENCES dbo.BnkUsers (UserId),
                CONSTRAINT FK_CF_FinanceAssetLocations_Household
                    FOREIGN KEY (HouseholdId) REFERENCES dbo.BnkHouseholds (HouseholdId),
                CONSTRAINT CK_CF_FinanceAssetLocations_SharedScope CHECK (
                    (IsShared = 0 AND HouseholdId IS NULL)
                    OR (IsShared = 1 AND HouseholdId IS NOT NULL)
                )
            );';

    IF OBJECT_ID(N'dbo.CF_FinanceAssetRooms', N'U') IS NULL
        EXEC sys.sp_executesql N'
            CREATE TABLE dbo.CF_FinanceAssetRooms (
                AssetRoomId INT IDENTITY(1,1) NOT NULL
                    CONSTRAINT PK_CF_FinanceAssetRooms PRIMARY KEY,
                ClientId UNIQUEIDENTIFIER NOT NULL
                    CONSTRAINT UQ_CF_FinanceAssetRooms_ClientId UNIQUE,
                OwnerUserId INT NOT NULL,
                HouseholdId INT NULL,
                LocationId INT NOT NULL,
                Name NVARCHAR(200) NOT NULL,
                IsShared BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceAssetRooms_IsShared DEFAULT 0,
                CreatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceAssetRooms_CreatedAt DEFAULT SYSUTCDATETIME(),
                UpdatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceAssetRooms_UpdatedAt DEFAULT SYSUTCDATETIME(),
                DeletedAt DATETIME2(3) NULL,
                Version ROWVERSION NOT NULL,
                CONSTRAINT FK_CF_FinanceAssetRooms_User
                    FOREIGN KEY (OwnerUserId) REFERENCES dbo.BnkUsers (UserId),
                CONSTRAINT FK_CF_FinanceAssetRooms_Household
                    FOREIGN KEY (HouseholdId) REFERENCES dbo.BnkHouseholds (HouseholdId),
                CONSTRAINT FK_CF_FinanceAssetRooms_Location
                    FOREIGN KEY (LocationId)
                    REFERENCES dbo.CF_FinanceAssetLocations (AssetLocationId),
                CONSTRAINT CK_CF_FinanceAssetRooms_SharedScope CHECK (
                    (IsShared = 0 AND HouseholdId IS NULL)
                    OR (IsShared = 1 AND HouseholdId IS NOT NULL)
                )
            );';

    IF OBJECT_ID(N'dbo.CF_FinanceAssetMovements', N'U') IS NULL
        EXEC sys.sp_executesql N'
            CREATE TABLE dbo.CF_FinanceAssetMovements (
                AssetMovementId INT IDENTITY(1,1) NOT NULL
                    CONSTRAINT PK_CF_FinanceAssetMovements PRIMARY KEY,
                ClientId UNIQUEIDENTIFIER NOT NULL
                    CONSTRAINT UQ_CF_FinanceAssetMovements_ClientId UNIQUE,
                OwnerUserId INT NOT NULL,
                HouseholdId INT NULL,
                AssetId INT NOT NULL,
                FromLocationId INT NULL,
                ToLocationId INT NULL,
                FromRoomLocation NVARCHAR(200) NULL,
                ToRoomLocation NVARCHAR(200) NULL,
                FromStatus NVARCHAR(30) NULL,
                ToStatus NVARCHAR(30) NULL,
                FromResponsiblePerson NVARCHAR(200) NULL,
                ToResponsiblePerson NVARCHAR(200) NULL,
                MovedAt DATETIME2(3) NOT NULL,
                IsShared BIT NOT NULL
                    CONSTRAINT DF_CF_FinanceAssetMovements_IsShared DEFAULT 0,
                CreatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceAssetMovements_CreatedAt DEFAULT SYSUTCDATETIME(),
                UpdatedAt DATETIME2(3) NOT NULL
                    CONSTRAINT DF_CF_FinanceAssetMovements_UpdatedAt DEFAULT SYSUTCDATETIME(),
                DeletedAt DATETIME2(3) NULL,
                Version ROWVERSION NOT NULL,
                CONSTRAINT FK_CF_FinanceAssetMovements_User
                    FOREIGN KEY (OwnerUserId) REFERENCES dbo.BnkUsers (UserId),
                CONSTRAINT FK_CF_FinanceAssetMovements_Household
                    FOREIGN KEY (HouseholdId) REFERENCES dbo.BnkHouseholds (HouseholdId),
                CONSTRAINT FK_CF_FinanceAssetMovements_Asset
                    FOREIGN KEY (AssetId)
                    REFERENCES dbo.CF_FinanceAssets (AssetId),
                CONSTRAINT FK_CF_FinanceAssetMovements_FromLocation
                    FOREIGN KEY (FromLocationId)
                    REFERENCES dbo.CF_FinanceAssetLocations (AssetLocationId),
                CONSTRAINT FK_CF_FinanceAssetMovements_ToLocation
                    FOREIGN KEY (ToLocationId)
                    REFERENCES dbo.CF_FinanceAssetLocations (AssetLocationId),
                CONSTRAINT CK_CF_FinanceAssetMovements_SharedScope CHECK (
                    (IsShared = 0 AND HouseholdId IS NULL)
                    OR (IsShared = 1 AND HouseholdId IS NOT NULL)
                ),
                CONSTRAINT CK_CF_FinanceAssetMovements_FromStatus CHECK (
                    FromStatus IS NULL OR FromStatus IN (N''AT_LOCATION'', N''IN_CUSTODY'')
                ),
                CONSTRAINT CK_CF_FinanceAssetMovements_ToStatus CHECK (
                    ToStatus IS NULL OR ToStatus IN (N''AT_LOCATION'', N''IN_CUSTODY'')
                )
            );';

    IF COL_LENGTH(N'dbo.CF_FinanceAssets', N'LocationId') IS NULL
        ALTER TABLE dbo.CF_FinanceAssets ADD LocationId INT NULL;
    IF COL_LENGTH(N'dbo.CF_FinanceAssets', N'LocationStatus') IS NULL
        ALTER TABLE dbo.CF_FinanceAssets
            ADD LocationStatus NVARCHAR(30) NULL;
    IF COL_LENGTH(N'dbo.CF_FinanceAssets', N'ResponsiblePerson') IS NULL
        ALTER TABLE dbo.CF_FinanceAssets ADD ResponsiblePerson NVARCHAR(200) NULL;
    IF COL_LENGTH(N'dbo.CF_FinanceAssets', N'PurchaseDate') IS NULL
        ALTER TABLE dbo.CF_FinanceAssets ADD PurchaseDate DATE NULL;
    IF COL_LENGTH(N'dbo.CF_FinanceAssets', N'Origin') IS NULL
        ALTER TABLE dbo.CF_FinanceAssets ADD Origin NVARCHAR(200) NULL;

    IF NOT EXISTS (
        SELECT 1 FROM sys.foreign_keys
        WHERE name = N'FK_CF_FinanceAssets_Location'
          AND parent_object_id = OBJECT_ID(N'dbo.CF_FinanceAssets')
    )
        ALTER TABLE dbo.CF_FinanceAssets
            ADD CONSTRAINT FK_CF_FinanceAssets_Location
                FOREIGN KEY (LocationId)
                REFERENCES dbo.CF_FinanceAssetLocations (AssetLocationId);

    IF NOT EXISTS (
        SELECT 1 FROM sys.check_constraints
        WHERE name = N'CK_CF_FinanceAssets_LocationStatus'
          AND parent_object_id = OBJECT_ID(N'dbo.CF_FinanceAssets')
    )
        EXEC sys.sp_executesql N'
            ALTER TABLE dbo.CF_FinanceAssets
                ADD CONSTRAINT CK_CF_FinanceAssets_LocationStatus CHECK (
                    LocationStatus IN (N''AT_LOCATION'', N''IN_CUSTODY'')
                );';

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceAssetLocations')
          AND name = N'UX_CF_FinanceAssetLocations_Household_Name_Active'
    )
        CREATE UNIQUE INDEX UX_CF_FinanceAssetLocations_Household_Name_Active
            ON dbo.CF_FinanceAssetLocations (HouseholdId, Name)
            WHERE HouseholdId IS NOT NULL AND DeletedAt IS NULL;

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceAssetLocations')
          AND name = N'UX_CF_FinanceAssetLocations_Owner_Name_Active'
    )
        CREATE UNIQUE INDEX UX_CF_FinanceAssetLocations_Owner_Name_Active
            ON dbo.CF_FinanceAssetLocations (OwnerUserId, Name)
            WHERE HouseholdId IS NULL AND DeletedAt IS NULL;

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceAssetRooms')
          AND name = N'UX_CF_FinanceAssetRooms_Household_Location_Name_Active'
    )
        CREATE UNIQUE INDEX UX_CF_FinanceAssetRooms_Household_Location_Name_Active
            ON dbo.CF_FinanceAssetRooms (HouseholdId, LocationId, Name)
            WHERE HouseholdId IS NOT NULL AND DeletedAt IS NULL;

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceAssetRooms')
          AND name = N'UX_CF_FinanceAssetRooms_Owner_Location_Name_Active'
    )
        CREATE UNIQUE INDEX UX_CF_FinanceAssetRooms_Owner_Location_Name_Active
            ON dbo.CF_FinanceAssetRooms (OwnerUserId, LocationId, Name)
            WHERE HouseholdId IS NULL AND DeletedAt IS NULL;

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceAssetRooms')
          AND name = N'IX_CF_FinanceAssetRooms_Location'
    )
        CREATE INDEX IX_CF_FinanceAssetRooms_Location
            ON dbo.CF_FinanceAssetRooms (LocationId, AssetRoomId)
            INCLUDE (DeletedAt);

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.CF_FinanceAssetMovements')
          AND name = N'IX_CF_FinanceAssetMovements_Asset_MovedAt'
    )
        CREATE INDEX IX_CF_FinanceAssetMovements_Asset_MovedAt
            ON dbo.CF_FinanceAssetMovements (AssetId, MovedAt DESC, AssetMovementId)
            INCLUDE (DeletedAt);

    DECLARE @Tables TABLE (TableName SYSNAME, IndexPrefix SYSNAME);
    INSERT INTO @Tables (TableName, IndexPrefix) VALUES
        (N'CF_FinanceAssetLocations', N'CF_FinanceAssetLocations'),
        (N'CF_FinanceAssetRooms', N'CF_FinanceAssetRooms'),
        (N'CF_FinanceAssetMovements', N'CF_FinanceAssetMovements');

    DECLARE @TableName SYSNAME;
    DECLARE @IndexPrefix SYSNAME;
    DECLARE table_cursor CURSOR LOCAL FAST_FORWARD FOR
        SELECT TableName, IndexPrefix FROM @Tables;
    OPEN table_cursor;
    FETCH NEXT FROM table_cursor INTO @TableName, @IndexPrefix;

    WHILE @@FETCH_STATUS = 0
    BEGIN
        DECLARE @OwnerIndex SYSNAME = N'IX_' + @IndexPrefix + N'_Owner_Version';
        DECLARE @HouseholdIndex SYSNAME = N'IX_' + @IndexPrefix + N'_Household_Version';

        IF NOT EXISTS (
            SELECT 1 FROM sys.indexes
            WHERE object_id = OBJECT_ID(N'dbo.' + @TableName) AND name = @OwnerIndex
        )
        BEGIN
            DECLARE @OwnerSql NVARCHAR(MAX) =
                N'CREATE INDEX ' + QUOTENAME(@OwnerIndex) + N' ON dbo.' +
                QUOTENAME(@TableName) + N' (OwnerUserId, Version) INCLUDE (DeletedAt);';
            EXEC sys.sp_executesql @OwnerSql;
        END;

        IF NOT EXISTS (
            SELECT 1 FROM sys.indexes
            WHERE object_id = OBJECT_ID(N'dbo.' + @TableName) AND name = @HouseholdIndex
        )
        BEGIN
            DECLARE @HouseholdSql NVARCHAR(MAX) =
                N'CREATE INDEX ' + QUOTENAME(@HouseholdIndex) + N' ON dbo.' +
                QUOTENAME(@TableName) + N' (HouseholdId, Version) INCLUDE (DeletedAt)
                  WHERE HouseholdId IS NOT NULL;';
            EXEC sys.sp_executesql @HouseholdSql;
        END;

        FETCH NEXT FROM table_cursor INTO @TableName, @IndexPrefix;
    END;

    CLOSE table_cursor;
    DEALLOCATE table_cursor;

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRANSACTION;
    THROW;
END CATCH;
