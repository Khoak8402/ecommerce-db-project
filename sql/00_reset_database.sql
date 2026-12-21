/*
 * 00_reset_database.sql
 * Idempotently drops and recreates the EcommerceMarketplace database
 * with READ_COMMITTED_SNAPSHOT enabled (storefront readers never block
 * flash-sale checkout writers).
 *
 * Target: MS SQL Server 2019 / 2022 / 2025 Developer Edition
 * Usage:  sqlcmd -S localhost -E -C -b -i sql\00_reset_database.sql
 */

USE master;
GO

IF DB_ID(N'EcommerceMarketplace') IS NOT NULL
BEGIN
    ALTER DATABASE EcommerceMarketplace
        SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
    DROP DATABASE EcommerceMarketplace;
END;
GO

CREATE DATABASE EcommerceMarketplace;
GO

ALTER DATABASE EcommerceMarketplace
    SET READ_COMMITTED_SNAPSHOT ON;
GO

SELECT
    name,
    compatibility_level,
    is_read_committed_snapshot_on
FROM sys.databases
WHERE name = N'EcommerceMarketplace';
GO
