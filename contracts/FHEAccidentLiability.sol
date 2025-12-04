// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract FHEAccidentLiability is SepoliaConfig {
    struct EncryptedAccidentData {
        uint256 id;
        euint32 encryptedVideoFeatures;
        euint32 encryptedTelemetry;
        uint256 timestamp;
    }

    struct LiabilityReport {
        string collisionAnalysis;
        string preliminaryResponsibility;
        bool isComputed;
    }

    uint256 public accidentCount;
    mapping(uint256 => EncryptedAccidentData) public encryptedAccidents;
    mapping(uint256 => LiabilityReport) public liabilityReports;

    mapping(string => euint32) private encryptedLiabilityCounters;
    string[] private liabilityCategories;

    mapping(uint256 => uint256) private decryptionRequestMap;

    event AccidentDataSubmitted(uint256 indexed id, uint256 timestamp);
    event DecryptionRequested(uint256 indexed id);
    event LiabilityReportComputed(uint256 indexed id);

    modifier onlyParticipant(uint256 accidentId) {
        _;
    }

    function submitEncryptedAccident(
        euint32 encryptedVideoFeatures,
        euint32 encryptedTelemetry
    ) public {
        accidentCount += 1;
        uint256 newId = accidentCount;

        encryptedAccidents[newId] = EncryptedAccidentData({
            id: newId,
            encryptedVideoFeatures: encryptedVideoFeatures,
            encryptedTelemetry: encryptedTelemetry,
            timestamp: block.timestamp
        });

        liabilityReports[newId] = LiabilityReport({
            collisionAnalysis: "",
            preliminaryResponsibility: "",
            isComputed: false
        });

        emit AccidentDataSubmitted(newId, block.timestamp);
    }

    function requestLiabilityDecryption(uint256 accidentId) public onlyParticipant(accidentId) {
        EncryptedAccidentData storage accident = encryptedAccidents[accidentId];
        require(!liabilityReports[accidentId].isComputed, "Report already computed");

        bytes32[] memory ciphertexts = new bytes32[](2);
        ciphertexts[0] = FHE.toBytes32(accident.encryptedVideoFeatures);
        ciphertexts[1] = FHE.toBytes32(accident.encryptedTelemetry);

        uint256 reqId = FHE.requestDecryption(ciphertexts, this.computeLiabilityReport.selector);
        decryptionRequestMap[reqId] = accidentId;

        emit DecryptionRequested(accidentId);
    }

    function computeLiabilityReport(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 accidentId = decryptionRequestMap[requestId];
        require(accidentId != 0, "Invalid request");

        FHE.checkSignatures(requestId, cleartexts, proof);

        string[] memory results = abi.decode(cleartexts, (string[]));

        LiabilityReport storage report = liabilityReports[accidentId];
        report.collisionAnalysis = results[0];
        report.preliminaryResponsibility = results[1];
        report.isComputed = true;

        if (!FHE.isInitialized(encryptedLiabilityCounters[results[1]])) {
            encryptedLiabilityCounters[results[1]] = FHE.asEuint32(0);
            liabilityCategories.push(results[1]);
        }
        encryptedLiabilityCounters[results[1]] = FHE.add(
            encryptedLiabilityCounters[results[1]],
            FHE.asEuint32(1)
        );

        emit LiabilityReportComputed(accidentId);
    }

    function getLiabilityReport(uint256 accidentId) public view returns (
        string memory collisionAnalysis,
        string memory preliminaryResponsibility,
        bool isComputed
    ) {
        LiabilityReport storage report = liabilityReports[accidentId];
        return (report.collisionAnalysis, report.preliminaryResponsibility, report.isComputed);
    }

    function getEncryptedLiabilityCount(string memory category) public view returns (euint32) {
        return encryptedLiabilityCounters[category];
    }

    function requestLiabilityCountDecryption(string memory category) public {
        euint32 count = encryptedLiabilityCounters[category];
        require(FHE.isInitialized(count), "Category not found");

        bytes32[] memory ciphertexts = new bytes32[](1);
        ciphertexts[0] = FHE.toBytes32(count);

        uint256 reqId = FHE.requestDecryption(ciphertexts, this.decryptLiabilityCount.selector);
        decryptionRequestMap[reqId] = bytes32ToUint(keccak256(abi.encodePacked(category)));
    }

    function decryptLiabilityCount(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 categoryHash = decryptionRequestMap[requestId];
        string memory category = getCategoryFromHash(categoryHash);

        FHE.checkSignatures(requestId, cleartexts, proof);

        uint32 count = abi.decode(cleartexts, (uint32));
    }

    function bytes32ToUint(bytes32 b) private pure returns (uint256) {
        return uint256(b);
    }

    function getCategoryFromHash(uint256 hash) private view returns (string memory) {
        for (uint i = 0; i < liabilityCategories.length; i++) {
            if (bytes32ToUint(keccak256(abi.encodePacked(liabilityCategories[i]))) == hash) {
                return liabilityCategories[i];
            }
        }
        revert("Category not found");
    }
}